import crypto from "node:crypto";

/**
 * Verify that an incoming request carries the configured ADMIN_API_KEY
 * using a constant-time comparison to prevent timing attacks.
 *
 * Accepts either:
 *   Authorization: Bearer <key>
 *   x-admin-key: <key>
 *
 * @param {Request} request
 * @param {string} [expectedKey]
 * @returns {{ authorized: boolean, configured: boolean, error: string|null }}
 */
export function verifyAdminRequest(request, expectedKey = process.env.ADMIN_API_KEY) {
  if (!expectedKey || expectedKey.trim().length < 8) {
    return {
      authorized: false,
      configured: false,
      error: "ADMIN_API_KEY is not configured on the server.",
    };
  }

  const authHeader = request.headers.get("authorization") || "";
  let provided = "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    provided = authHeader.slice(7).trim();
  } else {
    provided = (request.headers.get("x-admin-key") || "").trim();
  }

  if (!provided) {
    return {
      authorized: false,
      configured: true,
      error: "Admin key required for this action.",
    };
  }

  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expectedKey.trim(), "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return {
      authorized: false,
      configured: true,
      error: "Invalid admin key.",
    };
  }

  return { authorized: true, configured: true, error: null };
}

/**
 * Optional read-endpoint protection.
 * By default (REQUIRE_ADMIN_FOR_READ !== "true"), GET endpoints are public
 * read-only views of the archive while all mutations require ADMIN_API_KEY.
 * Set REQUIRE_ADMIN_FOR_READ=true for personal-only private archive access.
 *
 * @param {Request} request
 */
export function verifyReadRequest(request) {
  if (process.env.REQUIRE_ADMIN_FOR_READ === "true") {
    return verifyAdminRequest(request);
  }
  return { authorized: true, configured: true, error: null };
}

export function isReadProtectionEnabled() {
  return process.env.REQUIRE_ADMIN_FOR_READ === "true";
}
