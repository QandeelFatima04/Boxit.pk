import { NextResponse } from "next/server";
import { codEnabled, commerceEnabled, loadCommerceConfig } from "@/lib/commerce/config";
import { buildOffers, priceCart } from "@/lib/commerce/pricing";
import { getAllProducts } from "@/lib/content";
import { clientIp, rateLimit, sameOrigin } from "@/lib/lead-guard";
import { site } from "@/lib/site";

// Live totals for the cart and checkout. Display only: the order API prices
// the order again from scratch when it is placed.

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!sameOrigin(request, site.url)) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  if (!rateLimit("quote", clientIp(request), 120, 60_000)) {
    return NextResponse.json({ ok: false, error: "Too many requests. Please wait a moment." }, { status: 429 });
  }
  const config = loadCommerceConfig();
  if (!commerceEnabled(config)) {
    return NextResponse.json({ ok: false, error: "Online ordering isn't available right now." }, { status: 503 });
  }

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 10_000) throw new Error("too large");
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ ok: false, error: "We couldn't read that request." }, { status: 400 });
  }

  const result = priceCart(body.items, buildOffers(getAllProducts(), config), config, {
    city: typeof body.city === "string" ? body.city.slice(0, 60) : null,
    paymentMethod: body.paymentMethod === "cod" ? "cod" : null,
    codAvailable: codEnabled(config),
  });
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}
