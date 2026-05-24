/**
 * B18: /api/subscribe — rate-limiting tests (red step)
 *
 * Mechanism: Option B — @vercel/firewall checkRateLimit() (decided at review, D20).
 * @vercel/firewall is NOT installed; the factory mock below means Vitest does not need
 * it installed to run these tests.
 *
 * Covers:
 *   B18-R1  subscribe limited 10/min (blocked → 429 + resend NOT called; allowed → 200 + resend once)
 *   B18-R4  key derived from client IP (x-forwarded-for first segment, fallback x-real-ip);
 *           distinct IPs independent; missing IP signal → no throw, fallback key used
 *   B18-R5  blocked response → 429 + Retry-After header that is a positive integer seconds
 *   B18-R6  fail-open: if checkRateLimit throws/rejects, handler proceeds (200, resend called)
 *
 * --- Mock shape for checkRateLimit (documented for the implementer, OQ2) ---
 * The mock resolves to `{ rateLimited: boolean }` — the documented @vercel/firewall
 * return field. A blocked result is `{ rateLimited: true }`; an allowed result is
 * `{ rateLimited: false }`. Throwing simulates the backing store being unreachable (R6).
 * The implementer conforms the handler to whatever the real API returns; the tests assert
 * the *behaviour* (429 vs proceed, Retry-After present), not the exact firewall field set.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// @vercel/firewall mock — NOT installed; factory mock satisfies the import.
// ---------------------------------------------------------------------------
const mockCheckRateLimit = vi.fn()
vi.mock('@vercel/firewall', () => ({ checkRateLimit: mockCheckRateLimit }))

// ---------------------------------------------------------------------------
// Resend mock (kept identical to the B25 subscribe test so the route constructs)
// ---------------------------------------------------------------------------
const mockContactsCreate = vi.fn().mockResolvedValue({ error: null })
const mockEmailsSend = vi.fn().mockResolvedValue({ data: { id: 'email-123' }, error: null })
vi.mock('resend', () => ({
	Resend: class {
		contacts = { create: mockContactsCreate }
		emails = { send: mockEmailsSend }
	},
}))

// ---------------------------------------------------------------------------
// Env mock
// ---------------------------------------------------------------------------
vi.mock('$env/static/private', () => ({
	STRIPE_SECRET_KEY: 'sk_test_fake',
	STRIPE_WEBHOOK_SECRET: 'whsec_test',
	RESEND_API_KEY: 're_test_fake',
	RESEND_FROM: 'DEXTERLABS <hello@dxlb.nl>',
	RESEND_REPLY_TO: '',
	RESEND_ADMIN_EMAIL: '',
	RESEND_SEGMENT_ID: '',
	RESEND_WEBHOOK_SECRET: 'dGVzdC13ZWJob29rLXNlY3JldC0zMmJ5dGVz',
	SHIPPING_PRICE_NL: '695',
	SHIPPING_PRICE_EU: '895',
	SHIPPING_PRICE_WORLD: '1295',
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function callPOST(body: unknown, headers: Record<string, string> = {}) {
	const { POST } = await import('./+server.js')
	const request = new Request('http://localhost/api/subscribe', {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...headers },
		body: JSON.stringify(body),
	})
	try {
		return await POST({ request } as Parameters<typeof POST>[0])
	} catch (e: unknown) {
		if (
			e &&
			typeof e === 'object' &&
			'status' in e &&
			typeof (e as { status: unknown }).status === 'number'
		) {
			const err = e as { status: number; body?: { message?: string } }
			return new Response(err.body?.message ?? '', { status: err.status })
		}
		throw e
	}
}

const VALID_BODY = { email: 'user@example.com' }

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('B18 /api/subscribe rate limiting', () => {
	beforeEach(() => {
		vi.resetModules()
		mockCheckRateLimit.mockReset()
		mockContactsCreate.mockReset().mockResolvedValue({ error: null })
		mockEmailsSend.mockClear()
	})

	it('B18-R1 / 11th subscribe request in a window is blocked → 429, resend NOT called', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: true })
		const res = await callPOST(VALID_BODY, { 'x-forwarded-for': '203.0.113.10' })
		expect(res.status).toBe(429)
		expect(mockContactsCreate).not.toHaveBeenCalled()
	})

	it('B18-R1 / under-limit subscribe request proceeds → 200 { ok: true }, resend called once', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: false })
		const res = await callPOST(VALID_BODY, { 'x-forwarded-for': '203.0.113.10' })
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual({ ok: true })
		expect(mockContactsCreate).toHaveBeenCalledOnce()
		// Must have consulted the rate-limit check (not trivially proceeded).
		expect(mockCheckRateLimit).toHaveBeenCalled()
	})

	it('B18-R4 / key derived from x-forwarded-for first segment', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: false })
		await callPOST(VALID_BODY, { 'x-forwarded-for': '198.51.100.7, 70.41.3.18, 150.172.238.178' })
		expect(mockCheckRateLimit).toHaveBeenCalled()
		// The IP-derived key must appear somewhere in the check's arguments.
		const callJson = JSON.stringify(mockCheckRateLimit.mock.calls[0])
		expect(callJson).toContain('198.51.100.7')
		// The first segment, not a later one in the chain.
		expect(callJson).not.toContain('150.172.238.178')
	})

	it('B18-R4 / falls back to x-real-ip when x-forwarded-for is absent', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: false })
		await callPOST(VALID_BODY, { 'x-real-ip': '192.0.2.55' })
		const callJson = JSON.stringify(mockCheckRateLimit.mock.calls[0])
		expect(callJson).toContain('192.0.2.55')
	})

	it('B18-R4 / distinct IPs are checked with distinct keys', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: false })
		await callPOST(VALID_BODY, { 'x-forwarded-for': '203.0.113.1' })
		await callPOST(VALID_BODY, { 'x-forwarded-for': '203.0.113.2' })
		const a = JSON.stringify(mockCheckRateLimit.mock.calls[0])
		const b = JSON.stringify(mockCheckRateLimit.mock.calls[1])
		expect(a).toContain('203.0.113.1')
		expect(b).toContain('203.0.113.2')
		expect(a).not.toBe(b)
	})

	it('B18-R4 / missing IP signal does not throw, uses a non-empty fallback key', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: false })
		// No x-forwarded-for and no x-real-ip headers.
		const res = await callPOST(VALID_BODY)
		expect(res.status).toBe(200)
		expect(mockCheckRateLimit).toHaveBeenCalled()
		// A non-empty fallback key must have been passed for the check.
		const callJson = JSON.stringify(mockCheckRateLimit.mock.calls[0])
		expect(callJson).not.toContain('"key":""')
		expect(callJson).not.toContain("'key':''")
	})

	it('B18-R5 / blocked response carries a Retry-After header that is a positive integer seconds', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: true })
		const res = await callPOST(VALID_BODY, { 'x-forwarded-for': '203.0.113.10' })
		expect(res.status).toBe(429)
		const retryAfter = res.headers.get('retry-after')
		expect(retryAfter).not.toBeNull()
		expect(/^\d+$/.test(retryAfter ?? '')).toBe(true)
		expect(Number(retryAfter)).toBeGreaterThan(0)
	})

	it('B18-R6 / fail-open: check throws → handler proceeds (200, resend called)', async () => {
		mockCheckRateLimit.mockRejectedValue(new Error('firewall unreachable'))
		const res = await callPOST(VALID_BODY, { 'x-forwarded-for': '203.0.113.10' })
		expect(res.status).toBe(200)
		expect(mockContactsCreate).toHaveBeenCalledOnce()
		// The check was attempted (and the rejection swallowed), not skipped.
		expect(mockCheckRateLimit).toHaveBeenCalled()
	})
})
