import { NextResponse, type NextRequest } from "next/server";

// One address for the whole site: https://boxit.pk.
//
// Visitors reach the app through Cloudflare → nginx → Next. Cloudflare reports
// the scheme the *visitor* used in the CF-Visitor header ({"scheme":"http"}),
// whatever scheme it uses to reach the server, so redirecting on it can't loop.
// Requests for any other host (the 127.0.0.1:3002 health check, local dev)
// are left alone.

const APEX = "boxit.pk";
const WWW = `www.${APEX}`;

function visitorScheme(request: NextRequest): string | undefined {
  const cfVisitor = request.headers.get("cf-visitor");
  if (!cfVisitor) return undefined;
  try {
    return (JSON.parse(cfVisitor) as { scheme?: string }).scheme;
  } catch {
    return undefined;
  }
}

export function proxy(request: NextRequest) {
  const host = (request.headers.get("x-forwarded-host") || request.headers.get("host") || "")
    .split(":")[0]
    .toLowerCase();
  if (host !== APEX && host !== WWW) return NextResponse.next();

  const isHttp = visitorScheme(request) === "http";
  if (host === APEX && !isHttp) return NextResponse.next();

  const target = new URL(request.nextUrl.pathname + request.nextUrl.search, `https://${APEX}`);
  // 308 keeps the method, so a form POST to http:// isn't turned into a GET.
  return NextResponse.redirect(target, 308);
}

export const config = {
  // Hashed build assets are only ever requested from a page that already
  // loaded, so they need no redirect.
  matcher: ["/((?!_next/static).*)"],
};
