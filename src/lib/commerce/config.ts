import { readFileSync, statSync } from "node:fs";
import { sharedFile } from "@/lib/shared-file";

// Commercial settings for online ordering: prices, minimum and maximum
// quantities, delivery charges and Cash on Delivery terms.
//
// They live in a JSON file on the server (shared/commerce.json on the VPS, see
// config/commerce.example.json), not in the repository, so prices can change
// without a deploy and nothing is ever sold at a price someone guessed. A
// product or size with no price, or a city with no delivery charge, simply
// can't be ordered. The file is re-read whenever it changes.
//
// The on/off switches are environment variables, so the whole feature stays
// dark until it is turned on deliberately:
//   COMMERCE_ENABLED=true   show Add to Cart and accept orders
//   COD_ENABLED=true        offer Cash on Delivery
//   ONLINE_PAYMENTS_ENABLED reserved for Phase 2 (MCB eGate); ignored for now

export type PriceOption = {
  /** Size key, e.g. "small"; null for a product sold without sizes. */
  key: string | null;
  label: string | null;
  /** PKR per unit (per sheet, per kit). */
  unitPrice: number;
  minQty: number;
  maxQty: number | null;
};

export type ProductPricing = {
  /** What a quantity counts, e.g. "sheets" or "kits". */
  unitNoun: string;
  options: PriceOption[];
};

export type DeliveryCity = { name: string; fee: number };

export type CommerceConfig = {
  products: Record<string, ProductPricing>;
  delivery: {
    cities: DeliveryCity[];
    /** Charge for any city not listed, or null to deliver only to listed cities. */
    flatRate: number | null;
    /** Order subtotal at or above which delivery is free, or null for never. */
    freeDeliveryOver: number | null;
    /** Shown to customers, e.g. "3–5 working days". Null hides it. */
    estimate: string | null;
  };
  cod: {
    enabled: boolean;
    fee: number;
    /** Largest order total accepted on COD, or null for no limit. */
    maxOrderValue: number | null;
  };
};

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const isMoney = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100_000_000;
const isQty = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 1_000_000;
const str = (v: unknown, max = 80) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Validate a parsed settings file. Anything malformed or unpriced is left out
 * and reported, so a mistake makes a product unorderable rather than mispriced.
 */
export function parseCommerceConfig(raw: unknown): { config: CommerceConfig; problems: string[] } {
  const problems: string[] = [];
  const root = isObj(raw) ? raw : {};
  if (!isObj(raw)) problems.push("settings file is not a JSON object");

  const products: Record<string, ProductPricing> = {};
  for (const [slug, entry] of Object.entries(isObj(root.products) ? root.products : {})) {
    if (!isObj(entry)) {
      problems.push(`products.${slug}: not an object`);
      continue;
    }
    const unitNoun = str(entry.unitNoun, 30) ?? "units";
    const rawOptions: unknown[] = Array.isArray(entry.variants)
      ? entry.variants
      : [{ key: null, label: null, unitPrice: entry.unitPrice, minQty: entry.minQty, maxQty: entry.maxQty }];
    const options: PriceOption[] = [];
    const seen = new Set<string>();
    for (const [i, o] of rawOptions.entries()) {
      const where = Array.isArray(entry.variants) ? `products.${slug}.variants[${i}]` : `products.${slug}`;
      if (!isObj(o)) {
        problems.push(`${where}: not an object`);
        continue;
      }
      const key = Array.isArray(entry.variants) ? str(o.key, 40) : null;
      const label = Array.isArray(entry.variants) ? str(o.label) : null;
      if (Array.isArray(entry.variants) && (!key || !label)) {
        problems.push(`${where}: needs a key and a label`);
        continue;
      }
      if (key && seen.has(key)) {
        problems.push(`${where}: duplicate key "${key}"`);
        continue;
      }
      if (o.unitPrice == null) {
        problems.push(`${where}: no price set, so it can't be ordered`);
        continue;
      }
      if (!isMoney(o.unitPrice) || o.unitPrice === 0) {
        problems.push(`${where}: unitPrice must be a whole number of rupees above 0`);
        continue;
      }
      const minQty = o.minQty ?? 1;
      if (!isQty(minQty)) {
        problems.push(`${where}: minQty must be a whole number from 1`);
        continue;
      }
      const maxQty = o.maxQty ?? null;
      if (maxQty !== null && (!isQty(maxQty) || maxQty < minQty)) {
        problems.push(`${where}: maxQty must be a whole number no lower than minQty`);
        continue;
      }
      if (key) seen.add(key);
      options.push({ key, label, unitPrice: o.unitPrice, minQty, maxQty });
    }
    if (options.length) products[slug] = { unitNoun, options };
  }

  const d = isObj(root.delivery) ? root.delivery : {};
  const cities: DeliveryCity[] = [];
  for (const [i, c] of (Array.isArray(d.cities) ? d.cities : []).entries()) {
    const name = isObj(c) ? str(c.name, 60) : null;
    if (!name || !isObj(c)) {
      problems.push(`delivery.cities[${i}]: needs a name`);
      continue;
    }
    if (c.fee == null) {
      problems.push(`delivery.cities[${i}] (${name}): no delivery charge set, so it can't be delivered to`);
      continue;
    }
    if (!isMoney(c.fee)) {
      problems.push(`delivery.cities[${i}] (${name}): fee must be a whole number of rupees`);
      continue;
    }
    if (cities.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
      problems.push(`delivery.cities[${i}]: "${name}" is listed twice`);
      continue;
    }
    cities.push({ name, fee: c.fee });
  }
  const moneyOrNull = (v: unknown, where: string) => {
    if (v == null) return null;
    if (isMoney(v)) return v;
    problems.push(`${where}: must be a whole number of rupees or null`);
    return null;
  };

  const c = isObj(root.cod) ? root.cod : {};
  const codFee = c.fee == null ? 0 : moneyOrNull(c.fee, "cod.fee");

  return {
    config: {
      products,
      delivery: {
        cities,
        flatRate: moneyOrNull(d.flatRate, "delivery.flatRate"),
        freeDeliveryOver: moneyOrNull(d.freeDeliveryOver, "delivery.freeDeliveryOver"),
        estimate: str(d.estimate, 120),
      },
      cod: {
        // A malformed COD fee turns COD off rather than charging nothing.
        enabled: c.enabled === true && codFee !== null,
        fee: codFee ?? 0,
        maxOrderValue: moneyOrNull(c.maxOrderValue, "cod.maxOrderValue"),
      },
    },
    problems,
  };
}

let cache: { file: string; mtimeMs: number; config: CommerceConfig | null } | null = null;

/** The current settings, or null when the file is missing or unreadable. */
export function loadCommerceConfig(): CommerceConfig | null {
  const file = sharedFile("commerce.json", "COMMERCE_CONFIG_FILE");
  let mtimeMs: number;
  try {
    mtimeMs = statSync(file).mtimeMs;
  } catch {
    if (cache?.file !== file || cache.config !== null) console.warn(`[commerce] no settings file at ${file}`);
    cache = { file, mtimeMs: -1, config: null };
    return null;
  }
  if (cache && cache.file === file && cache.mtimeMs === mtimeMs) return cache.config;

  let config: CommerceConfig | null = null;
  try {
    const parsed = parseCommerceConfig(JSON.parse(readFileSync(file, "utf8")));
    config = parsed.config;
    for (const p of parsed.problems) console.warn(`[commerce] ${p}`);
  } catch (err) {
    console.error(`[commerce] could not read ${file}`, err);
  }
  cache = { file, mtimeMs, config };
  return config;
}

/** The secret that signs customers' order links. At least 32 characters. */
export function orderLinkSecret(): string | null {
  const s = process.env.ORDER_LINK_SECRET;
  return s && s.length >= 32 ? s : null;
}

/** Online ordering is on: switched on, configured, and able to sign order links. */
export function commerceEnabled(config = loadCommerceConfig()): config is CommerceConfig {
  return process.env.COMMERCE_ENABLED === "true" && !!config && !!orderLinkSecret();
}

export function codEnabled(config: CommerceConfig): boolean {
  return process.env.COD_ENABLED === "true" && config.cod.enabled;
}
