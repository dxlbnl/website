/**
 * B25: /api/resend-webhook — failing tests (red step)
 *
 * AC26  Missing Svix headers → HTTP 401 "Unauthorized"; db.insert not called
 * AC27  Invalid signature (wrong svix-signature value) → HTTP 401; db.insert not called
 * AC28  Valid signature, email.opened, single recipient → HTTP 200 "OK"; db.insert with correct values
 * AC29  Valid signature, email.opened, to is array → db.insert with recipientEmail = first element
 * AC30  Valid signature, email.opened, no broadcast_id → db.insert with broadcastId: null
 * AC31  Valid signature, email.delivered → HTTP 200; db.insert NOT called
 * AC32  db.insert chains .onConflictDoNothing()
 *
 * Signature strategy: generate a real Svix HMAC-SHA256 signature using
 * globalThis.crypto.subtle with a known base64-encoded 32-byte test secret.
 * This exercises the actual crypto path in the handler.
 *
 * Test secret (32 bytes, base64-encoded, no whsec_ prefix):
 *   dGVzdC13ZWJob29rLXNlY3JldC0zMmJ5dGVz
 *   (= "test-webhook-secret-32bytes" padded to 32 bytes)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// DB mock — chainable, resolves to undefined by default
// ---------------------------------------------------------------------------
type ChainMock = Record<string, unknown>

function makeChain(resolved: unknown = undefined): ChainMock {
	const chain: ChainMock = {}
	for (const m of [
		'insert',
		'update',
		'delete',
		'select',
		'from',
		'where',
		'set',
		'values',
		'onConflictDoNothing',
		'limit',
	]) {
		chain[m] = vi.fn(() => chain)
	}
	Object.defineProperty(chain, 'then', {
		get() {
			return (resolve: (v: unknown) => unknown) => Promise.resolve(resolved).then(resolve)
		},
	})
	return chain
}

const dbInsertChain = makeChain()
const mockDb = {
	insert: vi.fn(() => dbInsertChain),
	update: vi.fn(() => makeChain()),
	delete: vi.fn(() => makeChain()),
	select: vi.fn(() => makeChain([])),
}

vi.mock('$lib/server/db', () => ({ db: mockDb }))

// ---------------------------------------------------------------------------
// Env mock — RESEND_WEBHOOK_SECRET must be a valid base64 string of 32 bytes.
// "test-webhook-secret-32bytes" → base64: dGVzdC13ZWJob29rLXNlY3JldC0zMmJ5dGVz
// (exactly 27 chars of ASCII; we pad to 32 bytes with ASCII in the fixture below)
// Actual value used: btoa("test-webhook-secret-32bytesx!!!!") → 32 ASCII chars
// ---------------------------------------------------------------------------
const TEST_SECRET_RAW = 'test-webhook-secret-32bytesx!!!!' // exactly 32 ASCII chars
const TEST_SECRET_B64 = btoa(TEST_SECRET_RAW) // base64, no whsec_ prefix

vi.mock('$env/static/private', () => ({
	STRIPE_SECRET_KEY: 'sk_test_fake',
	STRIPE_WEBHOOK_SECRET: 'whsec_test',
	RESEND_API_KEY: 're_test_fake',
	RESEND_FROM: 'DEXTERLABS <hello@dxlb.nl>',
	RESEND_REPLY_TO: '',
	RESEND_ADMIN_EMAIL: '',
	RESEND_SEGMENT_ID: '',
	RESEND_WEBHOOK_SECRET: TEST_SECRET_B64,
	SHIPPING_PRICE_NL: '695',
	SHIPPING_PRICE_EU: '895',
	SHIPPING_PRICE_WORLD: '1295',
}))

// ---------------------------------------------------------------------------
// Signature helper — mirrors the handler's verifySvixSignature algorithm exactly:
//   HMAC-SHA256 of "{svix-id}.{svix-timestamp}.{body}" with the base64-decoded secret
// ---------------------------------------------------------------------------
async function computeSvixSignature(
	svixId: string,
	svixTimestamp: string,
	body: string,
): Promise<string> {
	const secretBytes = Uint8Array.from(atob(TEST_SECRET_B64), (c) => c.charCodeAt(0))
	const key = await crypto.subtle.importKey(
		'raw',
		secretBytes,
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	)
	const payload = `${svixId}.${svixTimestamp}.${body}`
	const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
	const computed = btoa(String.fromCharCode(...new Uint8Array(sig)))
	return `v1,${computed}`
}

// ---------------------------------------------------------------------------
// Helper to build a signed request
// ---------------------------------------------------------------------------
async function makeSignedRequest(body: string, overrideHeaders: Record<string, string | null> = {}) {
	const svixId = 'msg_test123'
	const svixTimestamp = String(Math.floor(Date.now() / 1000))
	const svixSignature = await computeSvixSignature(svixId, svixTimestamp, body)

	const headers: Record<string, string> = {
		'content-type': 'application/json',
		'svix-id': svixId,
		'svix-timestamp': svixTimestamp,
		'svix-signature': svixSignature,
	}

	// Apply overrides — null means remove the header
	for (const [k, v] of Object.entries(overrideHeaders)) {
		if (v === null) {
			delete headers[k]
		} else {
			headers[k] = v
		}
	}

	return new Request('http://localhost/api/resend-webhook', {
		method: 'POST',
		headers,
		body,
	})
}

async function callPOST(request: Request) {
	const { POST } = await import('./+server.js')
	return POST({ request } as Parameters<typeof POST>[0])
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('B25 /api/resend-webhook', () => {
	beforeEach(() => {
		vi.resetModules()
		mockDb.insert.mockClear()
		;(dbInsertChain.values as ReturnType<typeof vi.fn>).mockClear()
		;(dbInsertChain.onConflictDoNothing as ReturnType<typeof vi.fn>).mockClear()
	})

	it('AC26: missing Svix headers → HTTP 401 "Unauthorized"; db.insert not called', async () => {
		// POST with no svix-* headers at all
		const request = new Request('http://localhost/api/resend-webhook', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ type: 'email.opened', data: {} }),
		})
		const res = await callPOST(request)
		expect(res.status).toBe(401)
		const text = await res.text()
		expect(text).toBe('Unauthorized')
		expect(mockDb.insert).not.toHaveBeenCalled()
	})

	it('AC27: wrong svix-signature → HTTP 401; db.insert not called', async () => {
		const body = JSON.stringify({ type: 'email.opened', data: {} })
		const request = await makeSignedRequest(body, {
			'svix-signature': 'v1,invalidsignature==',
		})
		const res = await callPOST(request)
		expect(res.status).toBe(401)
		expect(mockDb.insert).not.toHaveBeenCalled()
	})

	it('AC28: valid signature, email.opened, single recipient → HTTP 200 "OK"; db.insert with correct values', async () => {
		const body = JSON.stringify({
			type: 'email.opened',
			data: { email_id: 'em_abc123', to: 'reader@example.com', broadcast_id: 'bc_xyz' },
		})
		const request = await makeSignedRequest(body)
		const res = await callPOST(request)
		expect(res.status).toBe(200)
		const text = await res.text()
		expect(text).toBe('OK')
		expect(mockDb.insert).toHaveBeenCalled()
		const insertValues = (dbInsertChain.values as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(insertValues.resendEmailId).toBe('em_abc123')
		expect(insertValues.broadcastId).toBe('bc_xyz')
		expect(insertValues.recipientEmail).toBe('reader@example.com')
	})

	it('AC29: valid signature, email.opened, to is array → db.insert with recipientEmail = first element', async () => {
		const body = JSON.stringify({
			type: 'email.opened',
			data: {
				email_id: 'em_arr123',
				to: ['a@example.com', 'b@example.com'],
				broadcast_id: 'bc_arr',
			},
		})
		const request = await makeSignedRequest(body)
		await callPOST(request)
		const insertValues = (dbInsertChain.values as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(insertValues.recipientEmail).toBe('a@example.com')
	})

	it('AC30: valid signature, email.opened, no broadcast_id → db.insert with broadcastId: null', async () => {
		const body = JSON.stringify({
			type: 'email.opened',
			data: { email_id: 'em_nobcast', to: 'reader@example.com' },
		})
		const request = await makeSignedRequest(body)
		await callPOST(request)
		const insertValues = (dbInsertChain.values as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(insertValues.broadcastId).toBeNull()
	})

	it('AC31: valid signature, email.delivered → HTTP 200; db.insert NOT called', async () => {
		const body = JSON.stringify({
			type: 'email.delivered',
			data: { email_id: 'em_del', to: 'reader@example.com' },
		})
		const request = await makeSignedRequest(body)
		const res = await callPOST(request)
		expect(res.status).toBe(200)
		expect(mockDb.insert).not.toHaveBeenCalled()
	})

	it('AC32: db.insert chains .onConflictDoNothing()', async () => {
		const body = JSON.stringify({
			type: 'email.opened',
			data: { email_id: 'em_conflict', to: 'reader@example.com', broadcast_id: 'bc_c' },
		})
		const request = await makeSignedRequest(body)
		await callPOST(request)
		expect(dbInsertChain.onConflictDoNothing).toHaveBeenCalled()
	})
})
