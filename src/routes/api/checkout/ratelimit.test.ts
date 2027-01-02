/**
 * B18: /api/checkout — rate-limiting tests (red step)
 *
 * Mechanism: Option B — @vercel/firewall checkRateLimit() (decided at review, D20).
 * @vercel/firewall is NOT installed; the factory mock below means Vitest does not need
 * it installed to run these tests.
 *
 * Covers:
 *   B18-R2  checkout limited 5/min (blocked → 429 + stripe NOT called; allowed → 200 + stripe once)
 *   B18-R5  blocked response → 429 + Retry-After header that is a positive integer seconds
 *   B18-R6  fail-open: if checkRateLimit throws/rejects, handler proceeds (200, stripe called)
 *
 * All requests carry `x-vercel-ip-country: NL` (as the existing B25 checkout tests do)
 * so region resolution succeeds and the handler reaches the Stripe call.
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
// Stripe mock (kept identical to the B25 checkout test so the route constructs)
// ---------------------------------------------------------------------------
const mockSessionCreate = vi.fn().mockResolvedValue({ url: 'https://checkout.stripe.com/fake' })
vi.mock('stripe', () => ({
	default: class {
		checkout = { sessions: { create: mockSessionCreate } }
		webhooks = { constructEvent: vi.fn() }
	},
}))

// ---------------------------------------------------------------------------
// Product loader mock
// ---------------------------------------------------------------------------
const PRODUCT_FIXTURE = {
	id: 'test-product',
	stripeProduct: 'prod_fake123',
	priceIncl: 2695,
	priceExcl: 2227,
	status: 'available',
}
const mockLoadProduct = vi.fn().mockResolvedValue(PRODUCT_FIXTURE)
vi.mock('#lib/server/products.ts', () => ({ loadProduct: mockLoadProduct }))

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
	const request = new Request('http://localhost/api/checkout', {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...headers },
		body: JSON.stringify(body),
	})
	const url = new URL('http://localhost/api/checkout')
	try {
		return await POST({ request, url } as Parameters<typeof POST>[0])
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

const NL = { 'x-vercel-ip-country': 'NL', 'x-forwarded-for': '203.0.113.10' }
const VALID_BODY = { product: 'test-product' }

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('B18 /api/checkout rate limiting', () => {
	beforeEach(() => {
		vi.resetModules()
		mockCheckRateLimit.mockReset()
		mockSessionCreate.mockReset().mockResolvedValue({ url: 'https://checkout.stripe.com/fake' })
		mockLoadProduct.mockReset().mockResolvedValue(PRODUCT_FIXTURE)
	})

	it('B18-R2 / 6th checkout request in a window is blocked → 429, stripe NOT called', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: true })
		const res = await callPOST(VALID_BODY, NL)
		expect(res.status).toBe(429)
		expect(mockSessionCreate).not.toHaveBeenCalled()
	})

	it('B18-R2 / under-limit checkout request proceeds → 200, stripe called once', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: false })
		const res = await callPOST(VALID_BODY, NL)
		expect(res.status).toBe(200)
		expect(mockSessionCreate).toHaveBeenCalledOnce()
		// Must have consulted the rate-limit check (not trivially proceeded).
		expect(mockCheckRateLimit).toHaveBeenCalled()
	})

	it('B18-R5 / blocked checkout response carries Retry-After as a positive integer seconds', async () => {
		mockCheckRateLimit.mockResolvedValue({ rateLimited: true })
		const res = await callPOST(VALID_BODY, NL)
		expect(res.status).toBe(429)
		const retryAfter = res.headers.get('retry-after')
		expect(retryAfter).not.toBeNull()
		expect(/^\d+$/.test(retryAfter ?? '')).toBe(true)
		expect(Number(retryAfter)).toBeGreaterThan(0)
	})

	it('B18-R6 / fail-open: check throws → checkout proceeds (200, stripe called)', async () => {
		mockCheckRateLimit.mockRejectedValue(new Error('firewall unreachable'))
		const res = await callPOST(VALID_BODY, NL)
		expect(res.status).toBe(200)
		expect(mockSessionCreate).toHaveBeenCalledOnce()
		// The check was attempted (and the rejection swallowed), not skipped.
		expect(mockCheckRateLimit).toHaveBeenCalled()
	})
})
