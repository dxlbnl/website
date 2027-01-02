import { createHmac, timingSafeEqual } from 'node:crypto';
import { STRIPE_WEBHOOK_SECRET } from '$app/env/private';
import { PUBLIC_SITE_URL } from '$app/env/public';

/** How long the link in the confirmation mail keeps working. */
const VALID_FOR_MS = 365 * 24 * 60 * 60 * 1000;

// Signed with the webhook secret: it is long and random, and an order cannot exist without it.
// A new webhook secret makes the links that were sent before stop working.
function sign(payload: string): string {
	if (!STRIPE_WEBHOOK_SECRET) throw new Error('STRIPE_WEBHOOK_SECRET is not set');
	return createHmac('sha256', STRIPE_WEBHOOK_SECRET)
		.update(`order-link:${payload}`)
		.digest('base64url');
}

/** The address that opens one order. The key is in the query, so it stays out of our statistics. */
export function createOrderLink(stripeSessionId: string, now = Date.now()): string {
	const payload = `${stripeSessionId}.${(now + VALID_FOR_MS).toString(36)}`;
	return `${PUBLIC_SITE_URL}/order/status/?key=${payload}.${sign(payload)}`;
}

/** The Stripe session of the order a key opens, or `undefined` for a wrong or expired key. */
export function readOrderKey(key: string | null, now = Date.now()): string | undefined {
	const [stripeSessionId, expires, signature, ...rest] = key?.split('.') ?? [];
	if (!stripeSessionId || !expires || !signature || rest.length > 0) return;

	const given = Buffer.from(signature);
	const expected = Buffer.from(sign(`${stripeSessionId}.${expires}`));
	if (given.length !== expected.length || !timingSafeEqual(given, expected)) return;

	return parseInt(expires, 36) > now ? stripeSessionId : undefined;
}
