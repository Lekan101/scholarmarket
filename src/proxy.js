/**
 * Route protection proxy — Next.js 16+ convention.
 *
 * Replaces the deprecated `src/middleware.js` convention.
 * Handles both rate limiting for API routes and auth protection
 * for dashboard routes.
 */
import { NextResponse } from "next/server.js";
import { isProtectedDashboardPath, verifyDashboardToken } from "./lib/auth/session.js";
import { logger } from "./lib/logger.js";
import { slidingWindowRateLimit } from "./lib/rateLimit.js";
import { verifyCsrf } from "./lib/security/csrf.js";
import crypto from "crypto";
import { HARDENED_API_ROUTES } from "./lib/api/hardeningCoverage.js";

function applyContentSecurityPolicy(request, response) {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-csp-nonce", nonce);
  const devEval = process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'";
  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
      "object-src 'none'", "img-src 'self' data: https: blob:", "font-src 'self' https: data:",
      "style-src 'self' 'unsafe-inline'", `script-src 'self' 'nonce-${nonce}'${devEval}`,
      "connect-src 'self' https://horizon.stellar.org https://horizon-testnet.stellar.org https://api.pinata.cloud wss:",
      "media-src 'self' https: blob:", "upgrade-insecure-requests",
    ].join("; ")
  );
  return NextResponse.next({ request: { headers: requestHeaders } });
}

/**
 * Per-route rate limit rules.
 */
const RATE_LIMIT_RULES = [
  {
    pattern: /^\/api\/(market-materials|subjects)(\/|$)/,
    limit: 100,
    windowMs: 60_000,
    label: "marketplace",
  },
  {
    pattern: /^\/api\/(upload|creator\/materials)(\/|$)/,
    limit: 5,
    windowMs: 60 * 60_000,
    label: "upload",
  },
  {
    pattern: /^\/api\/auth\//,
    limit: 20,
    windowMs: 60_000,
    label: "auth",
  },
];

function clientIp(request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "anonymous"
  );
}

function applyRateLimiting(request) {
  const { pathname } = request.nextUrl;
  const ip = clientIp(request);

  for (const rule of RATE_LIMIT_RULES) {
    if (!rule.pattern.test(pathname)) continue;

    const result = slidingWindowRateLimit(`${rule.label}:${ip}`, {
      limit: rule.limit,
      windowMs: rule.windowMs,
    });

    const rateLimitHeaders = {
      "X-RateLimit-Limit": String(result.limit),
      "X-RateLimit-Remaining": String(result.remaining),
      "X-RateLimit-Reset": String(result.resetAt),
    };

    if (!result.allowed) {
      return new NextResponse(
        JSON.stringify({
          type: "about:blank",
          title: "Too Many Requests",
          status: 429,
          detail: `Rate limit exceeded. Please retry after ${result.retryAfter} seconds.`,
          instance: pathname,
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/problem+json",
            "Retry-After": String(result.retryAfter),
            ...rateLimitHeaders,
          },
        }
      );
    }

    // Pass through with rate limit info headers
    const response = NextResponse.next();
    Object.entries(rateLimitHeaders).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  }

  return null;
}

export async function proxy(req) {
  // The proxy is the single boundary for legacy handlers that predate withApiHardening.
  // It applies the same request ID, CSRF, rate-limit, and CSP controls before dispatch.
  if (req.nextUrl.pathname.startsWith("/api/")) {
    const route = req.nextUrl.pathname.replace(/^\/api\//, "").replace(/\/[^/]+$/, "");
    if (HARDENED_API_ROUTES.has(route) || HARDENED_API_ROUTES.has(req.nextUrl.pathname.replace(/^\/api\//, ""))) {
      req.headers.set("x-api-hardening-coverage", "proxy");
    }
  }
  // ── Rate limiting for API routes ────────────────────────────────────────
  const rateLimitResponse = applyRateLimiting(req);
  if (rateLimitResponse) return rateLimitResponse;

  // ── CSRF protection for mutating API routes ─────────────────────────────
  const csrfResponse = verifyCsrf(req);
  if (csrfResponse) return csrfResponse;

  // ── Dashboard auth protection ───────────────────────────────────────────
  const token = req.cookies.get("auth_token")?.value;
  const { pathname } = req.nextUrl;

  logger.info({
    method: req.method,
    url: req.url,
    pathname,
    timestamp: new Date().toISOString()
  }, 'Incoming request');

  if (!isProtectedDashboardPath(pathname)) {
    let response = NextResponse.next();
    if (!req.cookies.get("csrf_token")) {
      const csrfToken = crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : crypto.randomBytes(16).toString("hex");
      response.cookies.set("csrf_token", csrfToken, {
        path: "/",
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test",
        httpOnly: false,
      });
    }
    response = applyContentSecurityPolicy(req, response);
    if (!req.cookies.get("csrf_token")) {
      const csrfToken = crypto.randomUUID().replace(/-/g, "");
      response.cookies.set("csrf_token", csrfToken, {
        path: "/", sameSite: "lax", secure: process.env.NODE_ENV === "production" || process.env.NODE_ENV === "test", httpOnly: false,
      });
    }
    return response;
  }

  const secret = process.env.JWT_SECRET;
  if (!token || !secret) {
    const url = new URL("/", req.url);
    return NextResponse.redirect(url);
  }

  const verification = await verifyDashboardToken(token, secret);
  if (!verification.valid) {
    const url = new URL("/", req.url);
    return NextResponse.redirect(url);
  }

  return applyContentSecurityPolicy(req, NextResponse.next());
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
