/**
 * Two devices that know each other share a secret. They exchange it over the direct connection, so
 * the server never sees it. With it, each side signs its half of the next handshake.
 */

export type Side = 'guest' | 'host';

function toBase64Url(bytes: Uint8Array): string {
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replaceAll('=', '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
	const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
	return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function createSecret(): string {
	return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function importKey(secret: string) {
	return crypto.subtle.importKey(
		'raw',
		fromBase64Url(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign', 'verify']
	);
}

// The sdp holds the fingerprint of the connection, so a proof is worth nothing on another one.
// The side and session keep it from being sent back or used again.
function message(side: Side, sessionId: string, sdp: string) {
	return new TextEncoder().encode(`${side}\n${sessionId}\n${sdp}`);
}

export async function createProof(secret: string, side: Side, sessionId: string, sdp: string) {
	const signature = await crypto.subtle.sign(
		'HMAC',
		await importKey(secret),
		message(side, sessionId, sdp)
	);
	return toBase64Url(new Uint8Array(signature));
}

/** False for a wrong proof, and also for one that is missing or malformed. */
export async function checkProof(
	secret: string | undefined,
	proof: string | undefined,
	side: Side,
	sessionId: string,
	sdp: string
): Promise<boolean> {
	if (!secret || !proof) return false;
	try {
		return await crypto.subtle.verify(
			'HMAC',
			await importKey(secret),
			fromBase64Url(proof),
			message(side, sessionId, sdp)
		);
	} catch {
		return false;
	}
}
