import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import type { DB } from "@/lib/db";

// Staff sign-in for the order dashboard.
//
// One account, set in the server's environment:
//   ADMIN_USERNAME       the login name
//   ADMIN_PASSWORD_HASH  made with `node scripts/hash-admin-password.mjs`
// The password itself is never stored anywhere. With either missing, sign-in
// is simply unavailable.
//
// A session is a random token in an HttpOnly, Secure, SameSite=Strict cookie.
// Only its SHA-256 is stored, so a copy of the database can't be used to sign
// in. Sessions end after 8 hours or on sign-out. Every change also needs the
// session's CSRF token in a header, and must come from the site itself.

const scrypt = (pw: string, salt: Buffer, len: number, opts: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCb(pw, salt, len, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const SESSION_HOURS = 8;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, 32, SCRYPT);
  // ":"-separated, not "$": Next's .env loader expands $NAME sequences.
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64url"), key.toString("base64url")].join(":");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, "base64url");
  if (expected.length !== 32) return false;
  const key = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64url"), 32, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return timingSafeEqual(key, expected);
}

// A fixed, valid hash to check against when the username is wrong, so a
// wrong username takes as long as a wrong password.
let decoyHash: Promise<string> | null = null;

function adminAccount() {
  const username = process.env.ADMIN_USERNAME?.trim();
  const passwordHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  return username && passwordHash ? { username, passwordHash } : null;
}

export function adminConfigured() {
  return adminAccount() !== null;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function sameText(a: string, b: string) {
  const x = Buffer.from(sha256(a));
  const y = Buffer.from(sha256(b));
  return timingSafeEqual(x, y);
}

/** Check credentials. Returns the username on success. */
export async function checkCredentials(username: unknown, password: unknown): Promise<string | null> {
  const account = adminAccount();
  if (!account || typeof username !== "string" || typeof password !== "string") return null;
  if (password.length > 200 || username.length > 100) return null;
  const nameOk = sameText(username.trim(), account.username);
  decoyHash ??= hashPassword(randomBytes(16).toString("hex"));
  const passOk = await verifyPassword(password, nameOk ? account.passwordHash : await decoyHash);
  return nameOk && passOk ? account.username : null;
}

export type AdminSession = { username: string; csrfToken: string; expiresAt: string };

export function createSession(db: DB, username: string): { token: string; session: AdminSession } {
  const token = randomBytes(32).toString("base64url");
  const csrfToken = randomBytes(24).toString("base64url");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_HOURS * 3600_000).toISOString();
  db.prepare(`DELETE FROM admin_sessions WHERE expires_at < ?`).run(now.toISOString());
  db.prepare(
    `INSERT INTO admin_sessions (token_hash, username, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)`,
  ).run(sha256(token), username, csrfToken, now.toISOString(), expiresAt);
  return { token, session: { username, csrfToken, expiresAt } };
}

export function getSession(db: DB, token: string | undefined | null): AdminSession | null {
  if (!token || token.length > 100) return null;
  const row = db
    .prepare(`SELECT username, csrf_token AS csrfToken, expires_at AS expiresAt FROM admin_sessions WHERE token_hash = ?`)
    .get(sha256(token)) as AdminSession | undefined;
  if (!row) return null;
  if (row.expiresAt <= new Date().toISOString()) {
    db.prepare(`DELETE FROM admin_sessions WHERE token_hash = ?`).run(sha256(token));
    return null;
  }
  // The account was renamed or removed since this session began.
  if (adminAccount()?.username !== row.username) return null;
  return row;
}

export function destroySession(db: DB, token: string | undefined | null) {
  if (token) db.prepare(`DELETE FROM admin_sessions WHERE token_hash = ?`).run(sha256(token));
}

export function csrfMatches(session: AdminSession, given: string | null): boolean {
  if (!given) return false;
  const a = Buffer.from(session.csrfToken);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Cookie name: the __Host- prefix makes browsers insist on Secure, path=/ and no Domain. */
export const SESSION_COOKIE = process.env.NODE_ENV === "production" ? "__Host-boxit_admin" : "boxit_admin";

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
};
