import { beforeEach, describe, expect, it } from "vitest";
import { normalisePkMobile, validateCustomer } from "@/lib/commerce/customer";
import {
  createOrder,
  getOrder,
  listOrders,
  newOrderNumber,
  ORDER_NUMBER_RE,
  orderAccessToken,
  updateOrder,
  validatePatch,
  verifyOrderAccess,
  type NewOrder,
} from "@/lib/commerce/orders";
import { openDb, type DB } from "@/lib/db";
import {
  checkCredentials,
  createSession,
  csrfMatches,
  destroySession,
  getSession,
  hashPassword,
  verifyPassword,
} from "@/lib/admin/auth";

const SECRET = "test-secret-0123456789-abcdefghijklmnop";

let db: DB;
beforeEach(() => {
  db = openDb(":memory:");
});

const order = (over: Partial<NewOrder> = {}): NewOrder => ({
  idempotencyKey: "key-0000000000000001",
  customer: {
    name: "Test Customer",
    phone: "+923001234567",
    email: "test@example.com",
    city: "Lahore",
    address: "House 1, Street 2, Test Town",
    postalCode: null,
    notes: null,
  },
  paymentMethod: "cod",
  lines: [
    {
      slug: "sample-kit",
      name: "Sample Kit",
      variant: null,
      variantLabel: null,
      unitNoun: "kits",
      unitPrice: 1000,
      qty: 2,
      minQty: 1,
      maxQty: null,
      lineTotal: 2000,
    },
  ],
  subtotal: 2000,
  deliveryFee: 200,
  codFee: 100,
  total: 2300,
  clientIp: "203.0.113.9",
  ...over,
});

describe("order numbers and private links", () => {
  it("are random and well-formed", () => {
    const n = new Set(Array.from({ length: 500 }, newOrderNumber));
    expect(n.size).toBe(500);
    for (const x of n) expect(x).toMatch(ORDER_NUMBER_RE);
  });

  it("a link only opens its own order", () => {
    const a = "BX-2345-6789";
    const b = "BX-2345-678A";
    const t = orderAccessToken(a, SECRET);
    expect(verifyOrderAccess(a, t, SECRET)).toBe(true);
    expect(verifyOrderAccess(b, t, SECRET)).toBe(false); // IDOR: someone else's number
    expect(verifyOrderAccess(a, t, `${SECRET}x`)).toBe(false); // different server key
    expect(verifyOrderAccess(a, undefined, SECRET)).toBe(false);
    expect(verifyOrderAccess(a, ["x"], SECRET)).toBe(false);
    expect(verifyOrderAccess(a, t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"), SECRET)).toBe(false);
  });
});

describe("creating orders", () => {
  it("stores the order, its items and a PKR total", () => {
    const r = createOrder(db, order());
    expect(r.kind).toBe("created");
    const o = getOrder(db, (r as { orderNumber: string }).orderNumber)!;
    expect(o).toMatchObject({ status: "pending", paymentMethod: "cod", paymentStatus: "pending_collection", total: 2300, currency: "PKR" });
    expect(o.items).toHaveLength(1);
  });

  it("a repeated request with the same key returns the same order (double click)", () => {
    const a = createOrder(db, order());
    const b = createOrder(db, order());
    expect(b.kind).toBe("replay");
    expect((b as { orderNumber: string }).orderNumber).toBe((a as { orderNumber: string }).orderNumber);
    expect(listOrders(db).total).toBe(1);
  });

  it("the same key with a different order is refused", () => {
    createOrder(db, order());
    const changed = order({ lines: [{ ...order().lines[0], qty: 3, lineTotal: 3000 }], subtotal: 3000, total: 3300 });
    expect(createOrder(db, changed).kind).toBe("conflict");
  });

  it("an identical order from the same phone under a new key is refused as a duplicate", () => {
    createOrder(db, order());
    expect(createOrder(db, order({ idempotencyKey: "key-0000000000000002" })).kind).toBe("duplicate");
  });

  it("the database refuses totals that don't add up, even if code had a bug", () => {
    expect(() => createOrder(db, order({ total: 1 }))).toThrow(/CHECK constraint/);
    expect(() =>
      createOrder(
        db,
        order({ idempotencyKey: "key-0000000000000003", lines: [{ ...order().lines[0], lineTotal: 1 }] }),
      ),
    ).toThrow(/CHECK constraint/);
    expect(listOrders(db).total).toBe(0); // nothing half-saved
  });

  it("doesn't keep the raw IP address", () => {
    createOrder(db, order());
    const row = db.prepare(`SELECT client_ip_hash FROM orders`).get() as { client_ip_hash: string };
    expect(row.client_ip_hash).not.toContain("203.0.113.9");
  });
});

describe("staff updates", () => {
  it("validates changes and refuses anything not on the list", () => {
    expect(validatePatch({ status: "shipped" }).ok).toBe(false);
    expect(validatePatch({ paymentStatus: "maybe" }).ok).toBe(false);
    expect(validatePatch({ total: 1 }).ok).toBe(false); // prices can't be edited
    expect(validatePatch({ codRemittedAmount: -1 }).ok).toBe(false);
    expect(validatePatch({ codRemittedAt: "yesterday" }).ok).toBe(false);
    expect(validatePatch({ status: "dispatched", trackingNumber: " TCS123 " })).toEqual({
      ok: true,
      value: { status: "dispatched", trackingNumber: "TCS123" },
    });
  });

  it("keeps payment status separate from order status and audits every change", () => {
    const r = createOrder(db, order()) as { orderNumber: string };
    const patch = validatePatch({ status: "delivered", codRemittedAmount: 2300, codRemittedAt: "2026-12-20" });
    if (!patch.ok) throw new Error(patch.error);
    const o = updateOrder(db, r.orderNumber, patch.value, "staff")!;
    expect(o.status).toBe("delivered");
    expect(o.paymentStatus).toBe("pending_collection"); // unchanged until staff mark it paid
    const events = db.prepare(`SELECT field, actor FROM order_events WHERE field != 'created'`).all();
    expect(events).toHaveLength(3);
  });

  it("search input can't inject SQL", () => {
    createOrder(db, order());
    expect(listOrders(db, { q: "' OR 1=1 --" }).total).toBe(0);
    expect(listOrders(db, { q: "%" }).total).toBe(0);
    expect(listOrders(db, { q: "Test Cust" }).total).toBe(1);
  });
});

describe("checkout details", () => {
  it("normalises Pakistani mobile numbers", () => {
    for (const n of ["0300 1234567", "+92 300 1234567", "923001234567", "0300-1234567", "0092 300 1234567"]) {
      expect(normalisePkMobile(n)).toBe("+923001234567");
    }
    for (const n of ["042 1234567", "0300123456", "12345", "+1 202 555 0100"]) expect(normalisePkMobile(n)).toBeNull();
  });

  it("requires name, mobile, city and a full address; email and postal code are optional", () => {
    const ok = validateCustomer({ name: "Ali Khan", phone: "03001234567", city: "Lahore", address: "House 5, Street 9, Model Town" });
    expect(ok.ok).toBe(true);
    const bad = validateCustomer({ name: "", phone: "1", email: "x@", city: "", address: "short", postalCode: "12" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(["address", "city", "email", "name", "phone", "postalCode"]);
  });

  it("refuses control characters and over-long input", () => {
    expect(validateCustomer({ name: "A\u0000B", phone: "03001234567", city: "Lahore", address: "House 5, Street 9" }).ok).toBe(false);
    expect(validateCustomer({ name: "Ali", phone: "03001234567", city: "Lahore", address: "x".repeat(501) }).ok).toBe(false);
  });
});

describe("staff sign-in", () => {
  it("hashes and checks passwords", async () => {
    const h = await hashPassword("correct horse battery staple");
    expect(h).not.toContain("correct");
    expect(h.split(":")).toHaveLength(6);
    expect(await verifyPassword("correct horse battery staple", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
  });

  it("only accepts the configured account", async () => {
    process.env.ADMIN_USERNAME = "boxit";
    process.env.ADMIN_PASSWORD_HASH = await hashPassword("a-long-test-password");
    expect(await checkCredentials("boxit", "a-long-test-password")).toBe("boxit");
    expect(await checkCredentials("boxit", "nope")).toBeNull();
    expect(await checkCredentials("admin", "a-long-test-password")).toBeNull();
    expect(await checkCredentials({}, [])).toBeNull();
  });

  it("sessions are stored hashed, need the CSRF token, and end on sign-out", async () => {
    process.env.ADMIN_USERNAME = "boxit";
    const { token, session } = createSession(db, "boxit");
    expect(db.prepare(`SELECT token_hash FROM admin_sessions`).get()).not.toEqual({ token_hash: token });
    expect(getSession(db, token)?.username).toBe("boxit");
    expect(getSession(db, "forged")).toBeNull();
    expect(csrfMatches(session, session.csrfToken)).toBe(true);
    expect(csrfMatches(session, "nope")).toBe(false);
    expect(csrfMatches(session, null)).toBe(false);
    destroySession(db, token);
    expect(getSession(db, token)).toBeNull();
  });

  it("expired sessions don't work", () => {
    process.env.ADMIN_USERNAME = "boxit";
    const { token } = createSession(db, "boxit");
    db.prepare(`UPDATE admin_sessions SET expires_at = ?`).run(new Date(Date.now() - 1000).toISOString());
    expect(getSession(db, token)).toBeNull();
  });
});
