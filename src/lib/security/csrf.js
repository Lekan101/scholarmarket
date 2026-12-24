/**
 * Same-origin and CSRF guards shared by the route protection proxy.
 *
 * Kept out of `src/proxy.js` so the Next.js proxy file convention keeps
 * exporting only the `proxy` function and its `config`, and so the origin
 * checks can be unit-tested in isolation with `NextRequest` instances.
 */
import { NextResponse } from "next/server.js";
import { logger } from "../logger.js";

/**
 * Mutating HTTP methods that must be protected against CSRF attacks.
 */
export const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Sensitive API routes requiring double-submit CSRF verification when cookie-authenticated.
 */
export const SENSITIVE_ROUTE_PATTERN = /^\/api\/(admin|checkout|materials\/upload|users|verification)(\/|$)/;

export function isSameOrigin(request) {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite.toLowerCase() === "cross-site") {
    return false;
  }

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originUrl = new URL(origin);
      const hostHeader = request.headers.get("x-forwarded-host") || request.headers.get("host") || request.nextUrl.host;
      const expectedHost = hostHeader.split(":")[0];
      const originHost = originUrl.hostname;

      if (originUrl.origin === request.nextUrl.origin) {
        return true;
      }

      if (originHost === expectedHost || originUrl.host === hostHeader) {
        return true;
      }

      // Allow localhost & 127.0.0.1 interoperability in development/test
      if (process.env.NODE_ENV !== "production") {
        const isLocalOrigin = originHost === "localhost" || originHost === "127.0.0.1";
        const isLocalHost = expectedHost === "localhost" || expectedHost === "127.0.0.1";
        if (isLocalOrigin && isLocalHost) {
          return true;
        }
      }

      return false;
    } catch {
      return false;
    }
  }

  // If no Origin header, check Referer if present
  const referer = request.headers.get("referer");
  if (referer) {
    try {
      const refererUrl = new URL(referer);
      const hostHeader = request.headers.get("x-forwarded-host") || request.headers.get("host") || request.nextUrl.host;
      const expectedHost = hostHeader.split(":")[0];
      if (refererUrl.origin === request.nextUrl.origin || refererUrl.hostname === expectedHost) {
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  return true;
}

/**
 * Validates CSRF protection for API mutating requests:
 * 1. Verifies Origin / Sec-Fetch-Site to reject cross-site mutating requests with 403.
 * 2. Enforces double-submit CSRF token for sensitive routes when cookie-authenticated.
 *
 * Returns a NextResponse when the request must be rejected, otherwise null.
 */
export function verifyCsrf(request) {
  const { pathname } = request.nextUrl;
  const method = request.method.toUpperCase();

  if (!pathname.startsWith("/api/") || !MUTATING_METHODS.has(method)) {
    return null;
  }

  // 1. Verify Origin and Sec-Fetch-Site
  if (!isSameOrigin(request)) {
    logger.warn({
      event: "csrf_cross_origin_rejected",
      method,
      pathname,
      origin: request.headers.get("origin"),
      secFetchSite: request.headers.get("sec-fetch-site"),
    }, "Cross-site mutating request rejected");

    return NextResponse.json(
      { error: "Forbidden: Cross-site request rejected" },
      { status: 403 }
    );
  }

  // 2. Double-submit CSRF token validation for sensitive routes when using cookie authentication
  const authToken = request.cookies.get("auth_token")?.value;
  const isSensitive = SENSITIVE_ROUTE_PATTERN.test(pathname);

  if (authToken && isSensitive) {
    const csrfCookie = request.cookies.get("csrf_token")?.value;
    const csrfHeader = request.headers.get("x-csrf-token");

    if (!csrfCookie || !csrfHeader || csrfCookie !== csrfHeader) {
      logger.warn({
        event: "csrf_double_submit_failed",
        method,
        pathname,
        hasCookie: Boolean(csrfCookie),
        hasHeader: Boolean(csrfHeader),
      }, "Double-submit CSRF verification failed");

      return NextResponse.json(
        { error: "Forbidden: Invalid or missing CSRF token" },
        { status: 403 }
      );
    }
  }

  return null;
}
