import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";
import { isSingleUser } from "@/lib/mode";

// Next 16 route-protection proxy (the renamed `middleware` convention). This is
// an OPTIMISTIC, cookie-presence gate only — it never touches the DB or calls
// getSession (the proxy runs on a network boundary and is not a session-
// management/authorization solution; see the Next 16 proxy docs). The real
// authorization backstop lives in server actions / RSC queries via
// requireUserId() from @/lib/tenant. Here we just bounce visitors with no
// session cookie to /sign-in before a protected page renders.

// Page/route prefixes reachable WITHOUT a session. The static-asset and most
// API exclusions are handled by `config.matcher` below; these are the
// remaining app routes the proxy itself must wave through.
const PUBLIC_PREFIXES = [
  "/sign-in",
  "/sign-up",
  "/api/auth", // Better Auth's own endpoints (sign-in/up/out, callbacks)
  "/api/health",
  "/api/metrics",
  "/api/cron", // triggered by the scheduler with its own secret
  "/api/images", // image route enforces session and ownership
];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

// ---------------------------------------------------------------------------
// Content-Security-Policy (nonce-based).
//
// A per-request nonce authorizes the root layout's one inline theme script and
// Next's own bootstrap scripts; `strict-dynamic` then lets those load the app's
// chunk scripts without host allow-listing. `'unsafe-inline'` is kept only as a
// fallback for legacy browsers — CSP3 browsers ignore it once a nonce/
// strict-dynamic is present, so modern clients still get strict enforcement.
// `style-src 'unsafe-inline'` is required (Tailwind + the Skeleton keyframes
// inject inline styles). Deliberately NO `upgrade-insecure-requests`: Sprig is
// commonly self-hosted over plain http on a LAN, and upgrading would break it.
// Set DISABLE_CSP=1 to turn this off (escape hatch for unusual deployments).
// -------------------------------------------------------------------------- */
function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https: 'unsafe-inline'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; ");
}

function newNonce(): string {
  // Edge-runtime safe (no Buffer): random bytes → base64 via btoa.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const CSP_DISABLED =
  process.env.DISABLE_CSP === "1" || process.env.DISABLE_CSP === "true";

export function proxy(request: NextRequest): NextResponse {
  const nonce = CSP_DISABLED ? "" : newNonce();
  const csp = CSP_DISABLED ? "" : buildCsp(nonce);

  // Continue to the app, attaching the CSP to the response and propagating the
  // nonce + CSP on the REQUEST headers so Next auto-nonces its bootstrap scripts
  // and the layout can read `x-nonce` for its inline theme script.
  const proceed = (): NextResponse => {
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-sprig-path", request.nextUrl.pathname + request.nextUrl.search);
    if (CSP_DISABLED) return NextResponse.next({ request: { headers: requestHeaders } });
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", csp);
    const res = NextResponse.next({ request: { headers: requestHeaders } });
    res.headers.set("Content-Security-Policy", csp);
    return res;
  };
  const redirectTo = (url: URL): NextResponse => {
    const res = NextResponse.redirect(url);
    if (!CSP_DISABLED) res.headers.set("Content-Security-Policy", csp);
    return res;
  };

  const { pathname } = request.nextUrl;

  // Single-user mode (self-host default): no login — never gate anything.
  if (isSingleUser()) {
    return proceed();
  }

  if (isPublicPath(pathname)) {
    return proceed();
  }

  // Better Auth sets a session cookie (default name `better-auth.session_token`,
  // with `__Secure-`/`__Host-` prefixes under HTTPS). `getSessionCookie` reads
  // the request cookies and returns the token value when present, accounting for
  // those prefixes — we treat a non-null result as "has a session". Fall back to
  // a raw cookie-name check if the helper is ever unavailable.
  const hasSession =
    getSessionCookie(request) != null ||
    request.cookies
      .getAll()
      .some((c) => c.name.includes("better-auth.session"));

  if (hasSession) {
    return proceed();
  }

  // No session cookie — redirect to sign-in, preserving the intended
  // destination so the user lands back where they were headed after auth.
  if (pathname.startsWith("/api/") || pathname.endsWith("/chat")) {
    return NextResponse.json({ ok: false, error: "Sign in again." }, { status: 401 });
  }
  const signInUrl = new URL("/sign-in", request.url);
  const target = pathname + request.nextUrl.search;
  if (target && target !== "/") {
    signInUrl.searchParams.set("redirect", target);
  }
  return redirectTo(signInUrl);
}

export const config = {
  // Import verifies the session and same origin in its route before reading
  // a bounded 100 MiB ZIP. Avoid buffering a second copy here.
  // Also exclude Next internals, static metadata and asset
  // files. Matcher values must be static constants so Next can analyze them at
  // build time. The always-public API routes (auth/health/metrics/cron/images)
  // still hit the proxy via this matcher but are waved through by isPublicPath,
  // which keeps the allow-list in one place.
  matcher: [
    "/((?!api/import$|_next/static|_next/image|favicon.ico|manifest.webmanifest|manifest.json|sw.js|icons/|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|avif|woff2?|ttf)$).*)",
  ],
};
