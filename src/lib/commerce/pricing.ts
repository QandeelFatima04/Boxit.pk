import type { Product } from "@/content/types";
import type { CommerceConfig, PriceOption } from "./config";

// Pure pricing: no I/O, so it can be tested directly. The order API and the
// cart's live totals both call priceCart(), and only its numbers are ever
// stored or charged — whatever the browser sends is treated as a request for
// a product, a size and a quantity, never as a price.

export const MAX_LINES = 20;
/** Absolute ceiling per line, whatever the settings say; larger orders are quoted. */
export const HARD_MAX_QTY = 1_000_000;

export type Offer = {
  slug: string;
  name: string;
  image?: string;
  unitNoun: string;
  /** True when the buyer must pick a size. */
  hasVariants: boolean;
  options: PriceOption[];
};

/** Products that can be ordered: flagged orderable in the catalogue AND priced in the settings. */
export function buildOffers(products: Product[], config: CommerceConfig): Record<string, Offer> {
  const offers: Record<string, Offer> = {};
  for (const p of products) {
    const pricing = config.products[p.slug];
    if (!p.orderable || !pricing) continue;
    offers[p.slug] = {
      slug: p.slug,
      name: p.name,
      image: p.image,
      unitNoun: pricing.unitNoun,
      hasVariants: pricing.options.some((o) => o.key !== null),
      options: pricing.options,
    };
  }
  return offers;
}

export type CartLineInput = { slug: unknown; variant?: unknown; qty: unknown };

export type PricedLine = {
  slug: string;
  name: string;
  variant: string | null;
  variantLabel: string | null;
  unitNoun: string;
  unitPrice: number;
  qty: number;
  minQty: number;
  maxQty: number | null;
  lineTotal: number;
};

export type PaymentMethod = "cod";

export type PriceResult = {
  ok: boolean;
  lines: PricedLine[];
  /** Problems with individual lines, keyed by their index in the request. */
  lineErrors: Record<number, string>;
  /** Problems with the order as a whole (destination, payment method…). */
  errors: string[];
  subtotal: number;
  /** null until a deliverable city is chosen. */
  deliveryFee: number | null;
  codFee: number;
  /** null until the delivery fee is known. */
  total: number | null;
};

export function formatQty(n: number) {
  return n.toLocaleString("en-PK");
}

/** Delivery charge for a city, or an error when it isn't delivered to. */
export function deliveryFor(
  city: string,
  delivery: CommerceConfig["delivery"],
  subtotal: number,
): { ok: true; fee: number; city: string } | { ok: false; error: string } {
  const wanted = city.trim().toLowerCase();
  const listed = delivery.cities.find((c) => c.name.toLowerCase() === wanted);
  let fee: number;
  let name: string;
  if (listed) {
    fee = listed.fee;
    name = listed.name;
  } else if (delivery.flatRate !== null && wanted) {
    fee = delivery.flatRate;
    name = city.trim();
  } else {
    return { ok: false, error: "We don't deliver to that city yet. Please choose another city or message us on WhatsApp." };
  }
  if (delivery.freeDeliveryOver !== null && subtotal >= delivery.freeDeliveryOver) fee = 0;
  return { ok: true, fee, city: name };
}

export function priceCart(
  input: unknown,
  offers: Record<string, Offer>,
  config: CommerceConfig,
  opts: { city?: string | null; paymentMethod?: PaymentMethod | null; codAvailable?: boolean } = {},
): PriceResult {
  const result: PriceResult = {
    ok: false,
    lines: [],
    lineErrors: {},
    errors: [],
    subtotal: 0,
    deliveryFee: null,
    codFee: 0,
    total: null,
  };

  if (!Array.isArray(input) || input.length === 0) {
    result.errors.push("Your cart is empty.");
    return result;
  }
  if (input.length > MAX_LINES) {
    result.errors.push(`Please order at most ${MAX_LINES} different items at a time.`);
    return result;
  }

  const seen = new Set<string>();
  input.forEach((raw: CartLineInput, i) => {
    const slug = typeof raw?.slug === "string" ? raw.slug : "";
    const offer = offers[slug];
    if (!offer) {
      result.lineErrors[i] = "This item can't be ordered online. Please request a quote for it instead.";
      return;
    }
    const variantKey = typeof raw.variant === "string" && raw.variant ? raw.variant : null;
    const option = offer.options.find((o) => o.key === variantKey);
    if (!option) {
      result.lineErrors[i] = offer.hasVariants
        ? `Please choose a size for ${offer.name}.`
        : `${offer.name} doesn't come in that option.`;
      return;
    }
    const id = `${slug}::${variantKey ?? ""}`;
    if (seen.has(id)) {
      result.lineErrors[i] = `${offer.name}${option.label ? ` (${option.label})` : ""} is in your cart twice.`;
      return;
    }
    seen.add(id);

    const qty = raw.qty;
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1) {
      result.lineErrors[i] = "Please enter a whole-number quantity.";
      return;
    }
    if (qty < option.minQty) {
      result.lineErrors[i] = `Minimum order for ${offer.name}${option.label ? ` (${option.label})` : ""} is ${formatQty(option.minQty)} ${offer.unitNoun}.`;
      return;
    }
    const cap = Math.min(option.maxQty ?? HARD_MAX_QTY, HARD_MAX_QTY);
    if (qty > cap) {
      result.lineErrors[i] = `For more than ${formatQty(cap)} ${offer.unitNoun}, please request a quote.`;
      return;
    }

    const lineTotal = option.unitPrice * qty;
    result.subtotal += lineTotal;
    result.lines.push({
      slug,
      name: offer.name,
      variant: option.key,
      variantLabel: option.label,
      unitNoun: offer.unitNoun,
      unitPrice: option.unitPrice,
      qty,
      minQty: option.minQty,
      maxQty: option.maxQty,
      lineTotal,
    });
  });

  if (opts.city != null && opts.city.trim()) {
    const d = deliveryFor(opts.city, config.delivery, result.subtotal);
    if (d.ok) result.deliveryFee = d.fee;
    else result.errors.push(d.error);
  }

  if (opts.paymentMethod === "cod") {
    if (!opts.codAvailable) result.errors.push("Cash on Delivery isn't available right now.");
    else result.codFee = config.cod.fee;
  } else if (opts.paymentMethod != null) {
    result.errors.push("Please choose a payment method we offer.");
  }

  if (result.deliveryFee !== null) result.total = result.subtotal + result.deliveryFee + result.codFee;

  if (
    opts.paymentMethod === "cod" &&
    result.total !== null &&
    config.cod.maxOrderValue !== null &&
    result.total > config.cod.maxOrderValue
  ) {
    result.errors.push(
      `Cash on Delivery is available for orders up to Rs ${formatQty(config.cod.maxOrderValue)}. Please reduce the order or contact us to arrange payment.`,
    );
  }

  result.ok =
    result.lines.length > 0 &&
    Object.keys(result.lineErrors).length === 0 &&
    result.errors.length === 0;
  return result;
}
