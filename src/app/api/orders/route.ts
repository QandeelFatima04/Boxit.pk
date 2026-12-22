import { NextResponse } from "next/server";
import { codEnabled, commerceEnabled, loadCommerceConfig, orderLinkSecret } from "@/lib/commerce/config";
import { validateCustomer } from "@/lib/commerce/customer";
import { confirmOrderToCustomer, notifyTeamOfOrder } from "@/lib/commerce/notify";
import { createOrder, getOrder, orderAccessToken } from "@/lib/commerce/orders";
import { buildOffers, deliveryFor, priceCart } from "@/lib/commerce/pricing";
import { getAllProducts } from "@/lib/content";
import { getDb } from "@/lib/db";
import { clientIp, rateLimit, sameOrigin } from "@/lib/lead-guard";
import { site } from "@/lib/site";

// Place an order. Everything the browser sends is re-checked here: which
// products, which sizes, how many, where to, how to pay. Prices and totals
// come only from the server's own settings.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 20_000;
const IDEMPOTENCY_RE = /^[A-Za-z0-9-]{16,64}$/;

function fail(status: number, body: Record<string, unknown>) {
  return NextResponse.json({ ok: false, ...body }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!sameOrigin(request, site.url)) {
    return fail(403, { error: "Please place your order from boxit.pk." });
  }
  const ip = clientIp(request);
  // Attempts (including ones with form mistakes) are limited generously here;
  // orders actually placed are limited more tightly just before saving.
  if (!rateLimit("order-attempt", ip, 30, 60 * 60 * 1000)) {
    return fail(429, { error: "Too many attempts. Please wait a little, or message us on WhatsApp." });
  }

  const config = loadCommerceConfig();
  const secret = orderLinkSecret();
  if (!commerceEnabled(config) || !secret) {
    return fail(503, { error: "Online ordering isn't available right now. Please request a quote or message us on WhatsApp." });
  }

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return fail(413, { error: "That order is too large to send. Please contact us instead." });
    body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("not an object");
  } catch {
    return fail(400, { error: "We couldn't read your order. Please try again." });
  }

  // Hidden field real visitors never see or fill. Answer with the same generic
  // error as a malformed request, so a bot learns nothing about why.
  if (typeof body.website === "string" && body.website.trim()) {
    console.warn("[order] honeypot filled, dropped", ip);
    return fail(400, { error: "We couldn't read your order. Please try again." });
  }

  const idempotencyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
  if (!IDEMPOTENCY_RE.test(idempotencyKey)) return fail(400, { error: "Please reload the page and try again." });

  const customer = validateCustomer(body.customer);
  if (!customer.ok) return fail(400, { error: "Please check the highlighted details.", fieldErrors: customer.errors });

  const destination = deliveryFor(customer.value.city, config.delivery, 0);
  if (!destination.ok) {
    return fail(400, { error: destination.error, fieldErrors: { city: destination.error } });
  }

  if (body.paymentMethod !== "cod") {
    return fail(400, { error: "Please choose a payment method we offer." });
  }

  const priced = priceCart(body.items, buildOffers(getAllProducts(), config), config, {
    city: customer.value.city,
    paymentMethod: "cod",
    codAvailable: codEnabled(config),
  });
  if (!priced.ok || priced.total === null || priced.deliveryFee === null) {
    return fail(400, {
      error: priced.errors[0] ?? Object.values(priced.lineErrors)[0] ?? "Please check your cart.",
      errors: priced.errors,
      lineErrors: priced.lineErrors,
    });
  }

  // Store the city exactly as listed in the delivery settings.
  const d = deliveryFor(customer.value.city, config.delivery, priced.subtotal);
  const city = d.ok ? d.city : customer.value.city;

  // Per visitor, plus a site-wide ceiling so a flood can't fill the order book.
  if (!rateLimit("order-ip", ip, 5, 60 * 60 * 1000) || !rateLimit("order-all", "all", 200, 60 * 60 * 1000)) {
    return fail(429, {
      error: "We've received several orders from you in a short time. Please wait a little, or message us on WhatsApp.",
    });
  }

  const db = getDb();
  let result;
  try {
    result = createOrder(db, {
      idempotencyKey,
      customer: { ...customer.value, city },
      paymentMethod: "cod",
      lines: priced.lines,
      subtotal: priced.subtotal,
      deliveryFee: priced.deliveryFee,
      codFee: priced.codFee,
      total: priced.total,
      clientIp: ip,
    });
  } catch (err) {
    console.error("[order] could not save order", err);
    return fail(500, { error: "We couldn't save your order. Nothing has been charged. Please try again or WhatsApp us." });
  }

  if (result.kind === "conflict") return fail(409, { error: "Please reload the page and place your order again." });
  if (result.kind === "duplicate") {
    return fail(409, {
      error: "It looks like you placed this exact order a few minutes ago. Please check for our confirmation, or WhatsApp us if you want a second one.",
    });
  }

  const order = getOrder(db, result.orderNumber)!;
  const url = `/order/${order.orderNumber}?t=${orderAccessToken(order.orderNumber, secret)}`;

  if (result.kind === "created") {
    console.log("[order] placed", order.orderNumber, order.total);
    // The order is already saved; email problems are logged, not shown to the customer.
    await notifyTeamOfOrder(order);
    await confirmOrderToCustomer(order, `${site.url}${url}`);
  }

  return NextResponse.json({ ok: true, orderNumber: order.orderNumber, url }, { headers: { "Cache-Control": "no-store" } });
}
