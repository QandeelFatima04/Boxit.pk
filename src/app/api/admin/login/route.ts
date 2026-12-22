import { NextResponse } from "next/server";
import {
  adminConfigured,
  checkCredentials,
  createSession,
  SESSION_COOKIE,
  SESSION_HOURS,
  sessionCookieOptions,
} from "@/lib/admin/auth";
import { getDb } from "@/lib/db";
import { clientIp, rateLimit, sameOrigin, underLimit } from "@/lib/lead-guard";
import { site } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (status: number, error: string) =>
  NextResponse.json({ ok: false, error }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (!sameOrigin(request, site.url)) return fail(403, "Forbidden");
  if (!adminConfigured()) return fail(503, "Sign-in isn't set up on this server.");

  const ip = clientIp(request);
  // 5 tries per 15 minutes from one address. Separately, after 30 failed
  // sign-ins in an hour from anywhere, sign-in pauses, so the password can't
  // be guessed from many addresses either. Only failures count towards that,
  // so nobody can lock staff out just by sending requests.
  if (!rateLimit("admin-login-ip", ip, 5, 15 * 60 * 1000) || !underLimit("admin-login-fail", "all", 30)) {
    console.warn("[admin] sign-in rate limit hit", ip);
    return fail(429, "Too many attempts. Please wait 15 minutes and try again.");
  }

  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 1000) throw new Error("too large");
    body = JSON.parse(text);
  } catch {
    return fail(400, "Please enter your username and password.");
  }

  const username = await checkCredentials(body.username, body.password);
  if (!username) {
    rateLimit("admin-login-fail", "all", 30, 60 * 60 * 1000);
    console.warn("[admin] failed sign-in", ip);
    return fail(401, "That username and password don't match.");
  }

  const { token } = createSession(getDb(), username);
  console.log("[admin] signed in", username, ip);
  const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(SESSION_COOKIE, token, { ...sessionCookieOptions, maxAge: SESSION_HOURS * 3600 });
  return res;
}
