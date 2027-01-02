/**
 * B18: /api/share (POST create session) — rate-limiting tests (red step)
 *
 * Mechanism: Option B — @vercel/firewall checkRateLimit() (decided at review, D20).
 * @vercel/firewall is NOT installed; the factory mock below means Vitest does not need
 * it installed to run these tests.
 *
 * Covers:
 *   B18-R3  share create limited 20/min (blocked → 429 + db.insert NOT called; allowed → 200 + db.insert once)
 *   B18-R5  blocked response → 429 + Retry-After header that is a positive integer seconds
 *   B18-R6  fail-open: if checkRateLimit throws/rejects, handler proceeds (200, db.insert called)
 *
 * Only the POST create path is in scope (the GET poll/[id] and /pending routes are out of
 * scope per the spec). The DELETE path is not rate-limited.
 *
 * checkRateLimit mock shape: resolves `{ rateLimited: boolean }`; see the subscribe
 * rate-limit test file for the full rationale (OQ2).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// @vercel/firewall mock — NOT installed; factory mock satisfies the import.
// ---------------------------------------------------------------------------
const mockCheckRateLimit = vi.fn()
vi.mock('@vercel/firewall', () => ({ checkRateLimit: mockCheckRateLimit }))

// ---------------------------------------------------------------------------
// nanoid mock
// ---------------------------------------------------------------------------
vi.mock('nanoid', () => ({ nanoid: vi.fn(() => 'test1234') }))

// ---------------------------------------------------------------------------
// DB mock — chainable, mirrors the B25 share test mock.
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
vi.mock('#lib/server/db/index.ts', () => ({ db: mockDb }))

// ---------------------------------------------------------------------------
// Env mock
// ---------------------------------------------------------------------------
vi.mock('$app/env/private', () => ({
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
	const request = new Request('http://localhost/api/share', {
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

const VALID_BODY = { offer: 'a'.repeat(50) }
const IP = { 'x-forwarded-for': '203.0.113.10' }

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('B18 /api/share POST rate limiting', () => {
	beforeEach(() => {
		vi.resetModules()
		mockCheckRateLimit.mockReset()
		mockDb.insert.mockClear()
		mockDb.delete.mockClear()
	})

	it('B18-R3 / over-limit share create is blocked → 429, db.insert NOT called', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: true })
		const res = await callPOST(VALID_BODY, IP)
		expect(res.status).toBe(429)
		expect(mockDb.insert).not.toHaveBeenCalled()
	})

	it('B18-R3 / under-limit share create proceeds → 200, db.insert called once', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: false })
		const res = await callPOST(VALID_BODY, IP)
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual({ id: 'test1234', key: expect.any(String) })
		expect(mockDb.insert).toHaveBeenCalledOnce()
		// Must have consulted the rate-limit check (not trivially proceeded).
		expect(mockCheckRateLimit).toHaveBeenCalled()
	})

	it('B18-R5 / blocked share response carries Retry-After as a positive integer seconds', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: true })
		const res = await callPOST(VALID_BODY, IP)
		expect(res.status).toBe(429)
		const retryAfter = res.headers.get('retry-after')
		expect(retryAfter).not.toBeNull()
		expect(/^\d+$/.test(retryAfter ?? '')).toBe(true)
		expect(Number(retryAfter)).toBeGreaterThan(0)
	})

	it('B18-R6 / fail-open: check throws → share create proceeds (200, db.insert called)', async () => {
		mockCheckRateLimit.mockRejectedValue(new Error('firewall unreachable'))
		const res = await callPOST(VALID_BODY, IP)
		expect(res.status).toBe(200)
		expect(mockDb.insert).toHaveBeenCalledOnce()
		// The check was attempted (and the rejection swallowed), not skipped.
		expect(mockCheckRateLimit).toHaveBeenCalled()
	})
})
