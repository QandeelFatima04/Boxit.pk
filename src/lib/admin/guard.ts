import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { sameOrigin } from "@/lib/lead-guard";
import { site } from "@/lib/site";
import { csrfMatches, getSession, SESSION_COOKIE, type AdminSession } from "./auth";

/** For admin pages: the signed-in session, or a redirect to the sign-in page. */
export async function requireAdminPage(): Promise<AdminSession> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const session = getSession(getDb(), token);
  if (!session) redirect("/admin/login");
  return session;
}

/** For admin pages that should only peek (the sign-in page itself). */
export async function currentAdmin(): Promise<AdminSession | null> {
  return getSession(getDb(), (await cookies()).get(SESSION_COOKIE)?.value);
}

function tokenFrom(request: Request): string | undefined {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === SESSION_COOKIE) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

const deny = (status: number, error: string) =>
  NextResponse.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * For admin APIs that change something: same site, signed in, and carrying
 * the session's CSRF token. Returns the session, or the response to send.
 */
export function requireAdminMutation(request: Request): { session: AdminSession; token: string } | NextResponse {
  if (!sameOrigin(request, site.url)) return deny(403, "Forbidden");
  const token = tokenFrom(request);
  const session = getSession(getDb(), token);
  if (!session || !token) return deny(401, "Please sign in again.");
  if (!csrfMatches(session, request.headers.get("x-csrf-token"))) return deny(403, "Please reload the page and try again.");
  return { session, token };
}
