import { describe, expect, it } from 'vitest';
import { checkProof, createProof, createSecret } from './pairing.ts';

describe('proof of a known device', () => {
	const secret = createSecret();

	it('accepts its own proof', async () => {
		const proof = await createProof(secret, 'guest', 'sess', 'sdp');
		expect(await checkProof(secret, proof, 'guest', 'sess', 'sdp')).toBe(true);
	});

	it('refuses it for another secret, side, session or connection', async () => {
		const proof = await createProof(secret, 'guest', 'sess', 'sdp');
		expect(await checkProof(createSecret(), proof, 'guest', 'sess', 'sdp')).toBe(false);
		expect(await checkProof(secret, proof, 'host', 'sess', 'sdp')).toBe(false);
		expect(await checkProof(secret, proof, 'guest', 'other', 'sdp')).toBe(false);
		expect(await checkProof(secret, proof, 'guest', 'sess', 'other')).toBe(false);
	});

	it('refuses a missing or malformed one', async () => {
		expect(await checkProof(undefined, 'x', 'guest', 'sess', 'sdp')).toBe(false);
		expect(await checkProof(secret, undefined, 'guest', 'sess', 'sdp')).toBe(false);
		expect(await checkProof(secret, '%%%', 'guest', 'sess', 'sdp')).toBe(false);
	});
});
