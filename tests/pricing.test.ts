import { describe, expect, it } from "vitest";
import { parseCommerceConfig } from "@/lib/commerce/config";
import { buildOffers, deliveryFor, priceCart } from "@/lib/commerce/pricing";
import type { Product } from "@/content/types";
import { products as realProducts } from "@/content/products";

// Test figures only — not Boxit's prices.
const RAW = {
  products: {
    "sample-kit": { unitNoun: "kits", unitPrice: 1000, minQty: 1, maxQty: 5 },
    "seed-paper-sheets-bulk": {
      unitNoun: "sheets",
      variants: [
        { key: "small", label: "Small", unitPrice: 10, minQty: 300, maxQty: null },
        { key: "large", label: "Large", unitPrice: 20, minQty: 300, maxQty: 2000 },
      ],
    },
    // Priced in the settings, but not flagged orderable in the catalogue.
    "custom-shopping-bags": { unitNoun: "bags", unitPrice: 50, minQty: 1 },
  },
  delivery: {
    cities: [
      { name: "Lahore", fee: 200 },
      { name: "Karachi", fee: 400 },
    ],
    flatRate: null,
    freeDeliveryOver: 50_000,
    estimate: null,
  },
  cod: { enabled: true, fee: 100, maxOrderValue: 30_000 },
};

const product = (slug: string, orderable: boolean): Product => ({
  slug,
  name: slug,
  tagline: "",
  description: "",
  category: "x",
  segments: [],
  purchasable: true,
  orderable,
});

const { config } = parseCommerceConfig(RAW);
const offers = buildOffers(
  [product("sample-kit", true), product("seed-paper-sheets-bulk", true), product("custom-shopping-bags", false)],
  config,
);
const price = (items: unknown, opts: Parameters<typeof priceCart>[3] = {}) => priceCart(items, offers, config, opts);

describe("eligibility", () => {
  it("only offers products that are flagged orderable AND priced", () => {
    expect(Object.keys(offers).sort()).toEqual(["sample-kit", "seed-paper-sheets-bulk"]);
  });

  it("refuses a product that isn't orderable, even if it's priced in the settings", () => {
    const r = price([{ slug: "custom-shopping-bags", qty: 10 }]);
    expect(r.ok).toBe(false);
    expect(r.lineErrors[0]).toMatch(/request a quote/);
  });

  it("refuses unknown products", () => {
    expect(price([{ slug: "nope", qty: 1 }]).ok).toBe(false);
  });

  it("in the real catalogue, only the sample kit and seed paper sheets are orderable", () => {
    expect(realProducts.filter((p) => p.orderable).map((p) => p.slug).sort()).toEqual([
      "sample-kit",
      "seed-paper-sheets-bulk",
    ]);
  });
});

describe("prices come only from the server", () => {
  it("ignores any price sent with the cart", () => {
    const r = price([{ slug: "sample-kit", qty: 2, price: 1, unitPrice: 1, lineTotal: 1 }]);
    expect(r.ok).toBe(true);
    expect(r.lines[0].unitPrice).toBe(1000);
    expect(r.subtotal).toBe(2000);
  });

  it("prices each size separately", () => {
    const r = price([
      { slug: "seed-paper-sheets-bulk", variant: "small", qty: 300 },
      { slug: "seed-paper-sheets-bulk", variant: "large", qty: 400 },
    ]);
    expect(r.ok).toBe(true);
    expect(r.subtotal).toBe(300 * 10 + 400 * 20);
  });
});

describe("minimum and maximum quantities", () => {
  it("defaults are enforced: 300 sheets minimum, per size", () => {
    expect(price([{ slug: "seed-paper-sheets-bulk", variant: "small", qty: 299 }]).ok).toBe(false);
    expect(price([{ slug: "seed-paper-sheets-bulk", variant: "small", qty: 300 }]).ok).toBe(true);
    expect(price([{ slug: "seed-paper-sheets-bulk", variant: "small", qty: 301 }]).ok).toBe(true);
    // 150 + 150 of two sizes doesn't add up to a valid order: each size needs 300.
    const split = price([
      { slug: "seed-paper-sheets-bulk", variant: "small", qty: 150 },
      { slug: "seed-paper-sheets-bulk", variant: "large", qty: 150 },
    ]);
    expect(split.ok).toBe(false);
    expect(Object.keys(split.lineErrors)).toHaveLength(2);
  });

  it("caps quantity where a maximum is set", () => {
    expect(price([{ slug: "seed-paper-sheets-bulk", variant: "large", qty: 2001 }]).ok).toBe(false);
    expect(price([{ slug: "sample-kit", qty: 6 }]).ok).toBe(false);
  });

  it("rejects fractional, negative, zero, huge and non-numeric quantities", () => {
    for (const qty of [0, -300, 300.5, "300", null, Number.NaN, Infinity, 1e12]) {
      expect(price([{ slug: "seed-paper-sheets-bulk", variant: "small", qty }]).ok, String(qty)).toBe(false);
    }
  });

  it("needs a real size for sized products", () => {
    expect(price([{ slug: "seed-paper-sheets-bulk", qty: 300 }]).ok).toBe(false);
    expect(price([{ slug: "seed-paper-sheets-bulk", variant: "giant", qty: 300 }]).ok).toBe(false);
  });

  it("refuses the same line twice (so a minimum can't be met by repeating a line)", () => {
    const r = price([
      { slug: "sample-kit", qty: 5 },
      { slug: "sample-kit", qty: 5 },
    ]);
    expect(r.ok).toBe(false);
  });

  it("refuses empty, malformed and oversized carts", () => {
    expect(price([]).ok).toBe(false);
    expect(price("x").ok).toBe(false);
    expect(price(Array.from({ length: 21 }, () => ({ slug: "sample-kit", qty: 1 }))).ok).toBe(false);
  });
});

describe("delivery and Cash on Delivery", () => {
  it("charges by city, case-insensitively, and refuses unlisted cities", () => {
    expect(deliveryFor("lahore ", config.delivery, 0)).toEqual({ ok: true, fee: 200, city: "Lahore" });
    expect(deliveryFor("Quetta", config.delivery, 0).ok).toBe(false);
  });

  it("uses the flat rate for unlisted cities when one is set", () => {
    const flat = { ...config.delivery, flatRate: 350 };
    expect(deliveryFor("Quetta", flat, 0)).toEqual({ ok: true, fee: 350, city: "Quetta" });
  });

  it("makes delivery free at the threshold", () => {
    expect(deliveryFor("Karachi", config.delivery, 50_000)).toMatchObject({ fee: 0 });
  });

  it("adds the COD fee and computes the total", () => {
    const r = price([{ slug: "sample-kit", qty: 2 }], { city: "Lahore", paymentMethod: "cod", codAvailable: true });
    expect(r).toMatchObject({ ok: true, subtotal: 2000, deliveryFee: 200, codFee: 100, total: 2300 });
  });

  it("refuses COD when it is switched off", () => {
    const r = price([{ slug: "sample-kit", qty: 1 }], { city: "Lahore", paymentMethod: "cod", codAvailable: false });
    expect(r.ok).toBe(false);
  });

  it("refuses COD above the maximum order value", () => {
    const r = price([{ slug: "seed-paper-sheets-bulk", variant: "large", qty: 2000 }], {
      city: "Lahore",
      paymentMethod: "cod",
      codAvailable: true,
    });
    expect(r.ok).toBe(false);
    expect(r.errors.join(" ")).toMatch(/Cash on Delivery is available for orders up to/);
  });

  it("refuses payment methods that aren't offered", () => {
    expect(price([{ slug: "sample-kit", qty: 1 }], { paymentMethod: "bitcoin" as never }).ok).toBe(false);
  });
});

describe("settings file validation", () => {
  it("leaves out anything without a price rather than guessing one", () => {
    const { config: c, problems } = parseCommerceConfig({
      products: {
        "sample-kit": { unitPrice: null },
        "seed-paper-sheets-bulk": { variants: [{ key: "small", label: "S", unitPrice: null, minQty: 300 }] },
      },
      delivery: { cities: [{ name: "Lahore", fee: null }] },
    });
    expect(c.products).toEqual({});
    expect(c.delivery.cities).toEqual([]);
    expect(problems.length).toBeGreaterThanOrEqual(3);
  });

  it("rejects bad numbers", () => {
    const { config: c } = parseCommerceConfig({
      products: {
        a: { unitPrice: -5 },
        b: { unitPrice: 10.5 },
        c: { unitPrice: "10" },
        d: { unitPrice: 0 },
        e: { unitPrice: 10, minQty: 0 },
        f: { unitPrice: 10, minQty: 300, maxQty: 100 },
      },
    });
    expect(c.products).toEqual({});
  });

  it("turns COD off if its fee is malformed", () => {
    expect(parseCommerceConfig({ cod: { enabled: true, fee: "abc" } }).config.cod.enabled).toBe(false);
  });

  it("the shipped example has no prices filled in", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const example = require("../config/commerce.example.json");
    const { config: c } = parseCommerceConfig(example);
    expect(c.products).toEqual({});
    expect(c.delivery.cities).toEqual([]);
    expect(c.cod.enabled).toBe(false);
  });
});
