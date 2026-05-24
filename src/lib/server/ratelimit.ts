import { checkRateLimit } from "@vercel/firewall";

/**
 * Derive the rate-limit key from the Vercel client-IP signal (B18-R4):
 * the first segment of `x-forwarded-for`, falling back to `x-real-ip`, and
 * finally a non-empty `'unknown'` literal so the key is never empty.
 */
export function clientIpKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip");
  if (realIp && realIp.trim()) return realIp.trim();
  return "unknown";
}

/**
 * Run the rate-limit check for `rateLimitId`, keyed on the client IP (B18-R1..R4).
 * Fails open (B18-R6): if the check throws/rejects, returns `{ blocked: false }`
 * so the handler proceeds.
 */
export async function rateLimit(
  rateLimitId: string,
  request: Request,
): Promise<{ blocked: boolean }> {
  const key = clientIpKey(request);
  try {
    const { rateLimited } = await checkRateLimit(rateLimitId, {
      request,
      rateLimitKey: key,
    });
    return { blocked: rateLimited };
  } catch (e) {
    console.error("[ratelimit] check failed, failing open", e);
    return { blocked: false };
  }
}

/**
 * Build the 429 response with a `Retry-After` header (B18-R5): a positive
 * integer number of seconds the caller should wait before retrying.
 */
export function rateLimitedResponse(): Response {
  return new Response("Too Many Requests", {
    status: 429,
    headers: { "retry-after": "60" },
  });
}
