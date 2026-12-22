import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { sharedFile } from "@/lib/shared-file";

// One SQLite file for orders and admin sessions: shared/boxit.db on the VPS
// (survives deploys), .data/boxit.db locally, or $BOXIT_DB_FILE.
//
// Migrations only ever ADD. Never edit or remove a migration that has
// shipped: append a new one. Each runs once, inside a transaction, and its
// number is recorded in schema_migrations.

const ORDER_STATUSES = ["pending", "confirmed", "processing", "dispatched", "delivered", "cancelled"] as const;
const PAYMENT_STATUSES = ["unpaid", "pending_collection", "paid", "failed", "refunded"] as const;
const inList = (xs: readonly string[]) => xs.map((x) => `'${x}'`).join(", ");

const MIGRATIONS: string[] = [
  // 1 — orders, their lines, an audit trail, payments (for Phase 2), admin sessions
  `
  CREATE TABLE orders (
    id                  INTEGER PRIMARY KEY,
    order_number        TEXT    NOT NULL UNIQUE,
    idempotency_key     TEXT    NOT NULL UNIQUE,
    request_hash        TEXT    NOT NULL,
    created_at          TEXT    NOT NULL,
    updated_at          TEXT    NOT NULL,
    status              TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN (${inList(ORDER_STATUSES)})),
    payment_method      TEXT    NOT NULL CHECK (payment_method IN ('cod', 'online')),
    payment_status      TEXT    NOT NULL CHECK (payment_status IN (${inList(PAYMENT_STATUSES)})),
    customer_name       TEXT    NOT NULL,
    phone               TEXT    NOT NULL,
    email               TEXT,
    city                TEXT    NOT NULL,
    address             TEXT    NOT NULL,
    postal_code         TEXT,
    notes               TEXT,
    currency            TEXT    NOT NULL DEFAULT 'PKR' CHECK (currency = 'PKR'),
    subtotal            INTEGER NOT NULL CHECK (subtotal > 0),
    delivery_fee        INTEGER NOT NULL CHECK (delivery_fee >= 0),
    cod_fee             INTEGER NOT NULL CHECK (cod_fee >= 0),
    total               INTEGER NOT NULL CHECK (total = subtotal + delivery_fee + cod_fee),
    courier             TEXT,
    tracking_number     TEXT,
    internal_notes      TEXT,
    cod_remitted_amount INTEGER CHECK (cod_remitted_amount IS NULL OR cod_remitted_amount >= 0),
    cod_remitted_at     TEXT,
    cod_remittance_ref  TEXT,
    client_ip_hash      TEXT
  );
  CREATE INDEX orders_created_at ON orders (created_at);
  CREATE INDEX orders_phone_hash ON orders (phone, request_hash, created_at);

  CREATE TABLE order_items (
    id            INTEGER PRIMARY KEY,
    order_id      INTEGER NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
    slug          TEXT    NOT NULL,
    variant       TEXT,
    name          TEXT    NOT NULL,
    variant_label TEXT,
    unit_noun     TEXT    NOT NULL,
    unit_price    INTEGER NOT NULL CHECK (unit_price > 0),
    qty           INTEGER NOT NULL CHECK (qty > 0),
    line_total    INTEGER NOT NULL CHECK (line_total = unit_price * qty),
    UNIQUE (order_id, slug, variant)
  );

  CREATE TABLE order_events (
    id        INTEGER PRIMARY KEY,
    order_id  INTEGER NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
    at        TEXT    NOT NULL,
    actor     TEXT    NOT NULL,
    field     TEXT    NOT NULL,
    old_value TEXT,
    new_value TEXT
  );
  CREATE INDEX order_events_order ON order_events (order_id, at);

  -- Phase 2: one row per confirmed provider transaction. The UNIQUE pair is what
  -- stops the same payment being applied twice.
  CREATE TABLE payments (
    id              INTEGER PRIMARY KEY,
    order_id        INTEGER NOT NULL REFERENCES orders (id) ON DELETE RESTRICT,
    provider        TEXT    NOT NULL,
    provider_txn_id TEXT    NOT NULL,
    amount          INTEGER NOT NULL CHECK (amount > 0),
    currency        TEXT    NOT NULL CHECK (currency = 'PKR'),
    status          TEXT    NOT NULL,
    created_at      TEXT    NOT NULL,
    UNIQUE (provider, provider_txn_id)
  );

  CREATE TABLE admin_sessions (
    token_hash TEXT PRIMARY KEY,
    username   TEXT NOT NULL,
    csrf_token TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
  `,
];

export type DB = Database.Database;

function migrate(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)`);
  const current =
    (db.prepare(`SELECT MAX(version) AS v FROM schema_migrations`).get() as { v: number | null }).v ?? 0;
  MIGRATIONS.forEach((sql, i) => {
    const version = i + 1;
    if (version <= current) return;
    db.transaction(() => {
      db.exec(sql);
      db.prepare(`INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)`).run(
        version,
        new Date().toISOString(),
      );
    })();
  });
}

/** Open (or create) a database at `file` and bring its schema up to date. */
export function openDb(file: string): DB {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);
  return db;
}

// Survive Next's dev-mode module reloads without opening a second handle.
const globalForDb = globalThis as unknown as { boxitDb?: DB };

export function getDb(): DB {
  globalForDb.boxitDb ??= openDb(sharedFile("boxit.db", "BOXIT_DB_FILE"));
  return globalForDb.boxitDb;
}

export { ORDER_STATUSES, PAYMENT_STATUSES };
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
