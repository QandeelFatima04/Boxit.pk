import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import type { DB, OrderStatus, PaymentStatus } from "@/lib/db";
import { ORDER_STATUSES, PAYMENT_STATUSES } from "@/lib/db";
import type { Customer } from "./customer";
import type { PaymentMethod, PricedLine } from "./pricing";

// ---------------------------------------------------------------- numbers ---

// No 0/O/1/I/L/U, so a number read out over the phone can't be misheard.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Random, non-sequential order number like BX-7KQ3-9XD2 (doesn't reveal order volume). */
export function newOrderNumber(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `BX-${s.slice(0, 4)}-${s.slice(4)}`;
}

export const ORDER_NUMBER_RE = /^BX-[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/;

// --------------------------------------------------------- customer links ---

/**
 * The secret part of a customer's order link (/order/BX-…?t=…). Derived from
 * the order number with a server-side key, so it is never stored, and knowing
 * or guessing an order number alone shows nothing.
 */
export function orderAccessToken(orderNumber: string, secret: string): string {
  return createHmac("sha256", secret).update(`order:${orderNumber}`).digest("base64url").slice(0, 32);
}

export function verifyOrderAccess(orderNumber: string, token: unknown, secret: string): boolean {
  if (typeof token !== "string" || token.length !== 32) return false;
  const expected = Buffer.from(orderAccessToken(orderNumber, secret));
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ----------------------------------------------------------------- create ---

export type NewOrder = {
  idempotencyKey: string;
  customer: Customer;
  paymentMethod: PaymentMethod;
  lines: PricedLine[];
  subtotal: number;
  deliveryFee: number;
  codFee: number;
  total: number;
  clientIp: string;
};

export type CreateResult =
  | { kind: "created"; orderNumber: string }
  | { kind: "replay"; orderNumber: string }
  | { kind: "conflict" }
  | { kind: "duplicate" };

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Fingerprint of what was ordered and by whom, to spot resubmissions. */
function requestHash(o: NewOrder) {
  return sha256(
    JSON.stringify({
      lines: o.lines.map((l) => [l.slug, l.variant, l.qty]),
      c: [o.customer.phone, o.customer.city, o.customer.address],
      m: o.paymentMethod,
    }),
  );
}

const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

/**
 * Store an order, exactly once.
 *
 * - The same idempotency key with the same order returns the existing order
 *   (a double-click or a retried request after a dropped connection).
 * - The same key with a different order is refused.
 * - An identical order from the same phone within 10 minutes under a new key
 *   (a second tab, a reload) is refused as a likely duplicate.
 */
export function createOrder(db: DB, o: NewOrder): CreateResult {
  const hash = requestHash(o);
  const now = new Date();
  const nowIso = now.toISOString();

  return db.transaction((): CreateResult => {
    const existing = db
      .prepare(`SELECT order_number, request_hash FROM orders WHERE idempotency_key = ?`)
      .get(o.idempotencyKey) as { order_number: string; request_hash: string } | undefined;
    if (existing) {
      return existing.request_hash === hash
        ? { kind: "replay", orderNumber: existing.order_number }
        : { kind: "conflict" };
    }

    const recent = db
      .prepare(`SELECT 1 FROM orders WHERE phone = ? AND request_hash = ? AND created_at >= ? LIMIT 1`)
      .get(o.customer.phone, hash, new Date(now.getTime() - DUPLICATE_WINDOW_MS).toISOString());
    if (recent) return { kind: "duplicate" };

    const insertOrder = db.prepare(`
      INSERT INTO orders (
        order_number, idempotency_key, request_hash, created_at, updated_at, status,
        payment_method, payment_status, customer_name, phone, email, city, address,
        postal_code, notes, subtotal, delivery_fee, cod_fee, total, client_ip_hash
      ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    let orderNumber = "";
    let orderId = 0;
    for (let attempt = 0; ; attempt++) {
      orderNumber = newOrderNumber();
      try {
        orderId = Number(
          insertOrder.run(
            orderNumber,
            o.idempotencyKey,
            hash,
            nowIso,
            nowIso,
            o.paymentMethod,
            o.paymentMethod === "cod" ? "pending_collection" : "unpaid",
            o.customer.name,
            o.customer.phone,
            o.customer.email,
            o.customer.city,
            o.customer.address,
            o.customer.postalCode,
            o.customer.notes,
            o.subtotal,
            o.deliveryFee,
            o.codFee,
            o.total,
            // Kept only as a hash: enough to spot abuse, not to identify anyone.
            sha256(`ip:${o.clientIp}`).slice(0, 16),
          ).lastInsertRowid,
        );
        break;
      } catch (err) {
        // A clash on the random order number: draw another. Anything else is real.
        const clash = String(err).includes("orders.order_number");
        if (!clash || attempt >= 5) throw err;
      }
    }

    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, slug, variant, name, variant_label, unit_noun, unit_price, qty, line_total)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const l of o.lines) {
      insertItem.run(orderId, l.slug, l.variant, l.name, l.variantLabel, l.unitNoun, l.unitPrice, l.qty, l.lineTotal);
    }
    db.prepare(
      `INSERT INTO order_events (order_id, at, actor, field, old_value, new_value) VALUES (?, ?, 'customer', 'created', NULL, ?)`,
    ).run(orderId, nowIso, o.paymentMethod);

    return { kind: "created", orderNumber };
  })();
}

// ------------------------------------------------------------------- read ---

export type OrderItem = {
  slug: string;
  variant: string | null;
  name: string;
  variantLabel: string | null;
  unitNoun: string;
  unitPrice: number;
  qty: number;
  lineTotal: number;
};

export type Order = {
  id: number;
  orderNumber: string;
  createdAt: string;
  updatedAt: string;
  status: OrderStatus;
  paymentMethod: "cod" | "online";
  paymentStatus: PaymentStatus;
  customerName: string;
  phone: string;
  email: string | null;
  city: string;
  address: string;
  postalCode: string | null;
  notes: string | null;
  currency: "PKR";
  subtotal: number;
  deliveryFee: number;
  codFee: number;
  total: number;
  courier: string | null;
  trackingNumber: string | null;
  internalNotes: string | null;
  codRemittedAmount: number | null;
  codRemittedAt: string | null;
  codRemittanceRef: string | null;
  items: OrderItem[];
};

type OrderRow = Record<string, unknown>;

function rowToOrder(r: OrderRow, items: OrderItem[]): Order {
  return {
    id: r.id as number,
    orderNumber: r.order_number as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    status: r.status as OrderStatus,
    paymentMethod: r.payment_method as "cod" | "online",
    paymentStatus: r.payment_status as PaymentStatus,
    customerName: r.customer_name as string,
    phone: r.phone as string,
    email: (r.email as string) ?? null,
    city: r.city as string,
    address: r.address as string,
    postalCode: (r.postal_code as string) ?? null,
    notes: (r.notes as string) ?? null,
    currency: "PKR",
    subtotal: r.subtotal as number,
    deliveryFee: r.delivery_fee as number,
    codFee: r.cod_fee as number,
    total: r.total as number,
    courier: (r.courier as string) ?? null,
    trackingNumber: (r.tracking_number as string) ?? null,
    internalNotes: (r.internal_notes as string) ?? null,
    codRemittedAmount: (r.cod_remitted_amount as number) ?? null,
    codRemittedAt: (r.cod_remitted_at as string) ?? null,
    codRemittanceRef: (r.cod_remittance_ref as string) ?? null,
    items,
  };
}

export function getOrder(db: DB, orderNumber: string): Order | null {
  if (!ORDER_NUMBER_RE.test(orderNumber)) return null;
  const row = db.prepare(`SELECT * FROM orders WHERE order_number = ?`).get(orderNumber) as OrderRow | undefined;
  if (!row) return null;
  const items = db
    .prepare(
      `SELECT slug, variant, name, variant_label AS variantLabel, unit_noun AS unitNoun,
              unit_price AS unitPrice, qty, line_total AS lineTotal
       FROM order_items WHERE order_id = ? ORDER BY id`,
    )
    .all(row.id) as OrderItem[];
  return rowToOrder(row, items);
}

export type OrderSummary = Pick<
  Order,
  "orderNumber" | "createdAt" | "status" | "paymentMethod" | "paymentStatus" | "customerName" | "phone" | "city" | "total"
>;

export function listOrders(
  db: DB,
  f: { status?: string; paymentStatus?: string; q?: string; limit?: number; offset?: number } = {},
): { orders: OrderSummary[]; total: number } {
  const where: string[] = [];
  const args: unknown[] = [];
  if (f.status && (ORDER_STATUSES as readonly string[]).includes(f.status)) {
    where.push("status = ?");
    args.push(f.status);
  }
  if (f.paymentStatus && (PAYMENT_STATUSES as readonly string[]).includes(f.paymentStatus)) {
    where.push("payment_status = ?");
    args.push(f.paymentStatus);
  }
  const q = f.q?.trim().slice(0, 60);
  if (q) {
    // Bound parameters, with LIKE wildcards in the search text escaped.
    const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    where.push(`(order_number LIKE ? ESCAPE '\\' OR customer_name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\' OR city LIKE ? ESCAPE '\\')`);
    args.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 200);
  const offset = Math.max(f.offset ?? 0, 0);
  const total = (db.prepare(`SELECT COUNT(*) AS n FROM orders ${clause}`).get(...args) as { n: number }).n;
  const orders = db
    .prepare(
      `SELECT order_number AS orderNumber, created_at AS createdAt, status, payment_method AS paymentMethod,
              payment_status AS paymentStatus, customer_name AS customerName, phone, city, total
       FROM orders ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, limit, offset) as OrderSummary[];
  return { orders, total };
}

export type OrderEvent = { at: string; actor: string; field: string; oldValue: string | null; newValue: string | null };

export function getOrderEvents(db: DB, orderId: number): OrderEvent[] {
  return db
    .prepare(
      `SELECT at, actor, field, old_value AS oldValue, new_value AS newValue
       FROM order_events WHERE order_id = ? ORDER BY id DESC`,
    )
    .all(orderId) as OrderEvent[];
}

// ----------------------------------------------------------------- update ---

/** What staff may change, mapped to its column. Nothing else is writable. */
const EDITABLE = {
  status: "status",
  paymentStatus: "payment_status",
  courier: "courier",
  trackingNumber: "tracking_number",
  internalNotes: "internal_notes",
  codRemittedAmount: "cod_remitted_amount",
  codRemittedAt: "cod_remitted_at",
  codRemittanceRef: "cod_remittance_ref",
} as const;

export type OrderPatch = Partial<Record<keyof typeof EDITABLE, unknown>>;

/** Check and normalise a patch from the dashboard. Returns errors or clean values. */
export function validatePatch(patch: unknown): { ok: true; value: Record<string, string | number | null> } | { ok: false; error: string } {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return { ok: false, error: "Nothing to update." };
  const out: Record<string, string | number | null> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in EDITABLE)) return { ok: false, error: `"${k}" can't be changed.` };
    const key = k as keyof typeof EDITABLE;
    if (key === "status") {
      if (!(ORDER_STATUSES as readonly unknown[]).includes(v)) return { ok: false, error: "Unknown order status." };
      out[key] = v as string;
    } else if (key === "paymentStatus") {
      if (!(PAYMENT_STATUSES as readonly unknown[]).includes(v)) return { ok: false, error: "Unknown payment status." };
      out[key] = v as string;
    } else if (key === "codRemittedAmount") {
      if (v === null || v === "") out[key] = null;
      else if (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100_000_000) out[key] = v as number;
      else return { ok: false, error: "Remitted amount must be a whole number of rupees." };
    } else if (key === "codRemittedAt") {
      if (v === null || v === "") out[key] = null;
      else if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))) out[key] = v;
      else return { ok: false, error: "Remittance date must be a date (YYYY-MM-DD)." };
    } else {
      if (v === null) out[key] = null;
      else if (typeof v === "string") {
        const max = key === "internalNotes" ? 2000 : 120;
        const s = v.trim();
        if (s.length > max) return { ok: false, error: `${key} is too long (max ${max} characters).` };
        out[key] = s || null;
      } else return { ok: false, error: `${key} must be text.` };
    }
  }
  if (!Object.keys(out).length) return { ok: false, error: "Nothing to update." };
  return { ok: true, value: out };
}

/** Apply a validated patch and record every changed field in the audit trail. */
export function updateOrder(
  db: DB,
  orderNumber: string,
  patch: Record<string, string | number | null>,
  actor: string,
): Order | null {
  return db.transaction(() => {
    const order = getOrder(db, orderNumber);
    if (!order) return null;
    const now = new Date().toISOString();
    const logEvent = db.prepare(
      `INSERT INTO order_events (order_id, at, actor, field, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const sets: string[] = [];
    const args: (string | number | null)[] = [];
    for (const [key, value] of Object.entries(patch)) {
      const before = order[key as keyof Order] as string | number | null;
      if (before === value) continue;
      sets.push(`${EDITABLE[key as keyof typeof EDITABLE]} = ?`);
      args.push(value);
      logEvent.run(order.id, now, actor, key, before == null ? null : String(before), value == null ? null : String(value));
    }
    if (sets.length) {
      db.prepare(`UPDATE orders SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`).run(...args, now, order.id);
    }
    return getOrder(db, orderNumber);
  })();
}
