import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { STRIPE_WEBHOOK_SECRET } from '$app/env/private';

// Keys for the two sides of a share session. They are derived, so nothing extra is stored.
// Signed with the webhook secret, like the order links: it is long and random.
function sign(payload: string): string {
	if (!STRIPE_WEBHOOK_SECRET) throw new Error('STRIPE_WEBHOOK_SECRET is not set');
	return createHmac('sha256', STRIPE_WEBHOOK_SECRET).update(`share:${payload}`).digest('base64url');
}

/** Given to the device that starts a session. */
export const hostKey = (id: string) => sign(`host:${id}`);

/** Given to a guest. It belongs to one request, so it stops working when another takes its place. */
export const guestKey = (id: string, offer: string) => sign(`guest:${id}:${offer}`);

/** Names the request the host looks at, so an approval can never land on a later one. */
export const requestId = (offer: string) => createHash('sha256').update(offer).digest('base64url');

/** Which side of the session a key belongs to. */
export function roleOf(
	key: string | null,
	session: { id: string; offer: string }
): 'host' | 'guest' | null {
	if (!key) return null;
	const is = (expected: string) => {
		const a = Buffer.from(key);
		const b = Buffer.from(expected);
		return a.length === b.length && timingSafeEqual(a, b);
	};
	if (is(hostKey(session.id))) return 'host';
	if (session.offer && is(guestKey(session.id, session.offer))) return 'guest';
	return null;
}
