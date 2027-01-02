/**
 * B25: /api/checkout — failing tests (red step)
 *
 * AC1   Missing `product` field in body → HTTP 400, body contains "Missing product"
 * AC2   Unknown product slug (loadProduct returns undefined) → HTTP 400, "Not a valid product"
 * AC3   Valid product, no region header → HTTP 400, "Missing region"; Stripe not called
 * AC4   Valid product, NL → HTTP 200; unit_amount=priceIncl (2695), tax_behavior="inclusive"
 * AC5   Valid product, DE (EU non-NL) → unit_amount=priceIncl, tax_behavior="inclusive"
 * AC6   Valid product, US (World) → unit_amount=priceExcl (2227), tax_behavior="exclusive"
 * AC7   isPreorder metadata: status="coming-soon" → "true"; status="available" → "false"
 * AC8   Shipping tax_behavior matches EU status
 *
 * Note (OQ1): The checkout route uses import.meta.glob to load products, which cannot
 * be intercepted by vi.mock on the content file paths. These tests mock
 * `#lib/server/products.ts` — a loader module the implementer must extract from the route
 * as part of this item. Tests fail today because that module does not exist yet.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Stripe mock — class constructor form required by Vitest
// ---------------------------------------------------------------------------
const mockSessionCreate = vi.fn().mockResolvedValue({ url: 'https://checkout.stripe.com/fake' })
const mockStripeInstance = {
	checkout: { sessions: { create: mockSessionCreate } },
	webhooks: { constructEvent: vi.fn() },
}
vi.mock('stripe', () => ({
	default: class {
		checkout = mockStripeInstance.checkout
		webhooks = mockStripeInstance.webhooks
	},
}))

// ---------------------------------------------------------------------------
// Product loader mock — $lib/server/products must be extracted by implementer.
// Tests fail today because this module does not exist.
// ---------------------------------------------------------------------------
const PRODUCT_FIXTURE = {
	id: 'test-product',
	stripeProduct: 'prod_fake123',
	priceIncl: 2695,
	priceExcl: 2227,
	status: 'available',
}

const mockLoadProduct = vi.fn().mockResolvedValue(PRODUCT_FIXTURE)

vi.mock('#lib/server/products.ts', () => ({
	loadProduct: mockLoadProduct,
}))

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

vi.mock('$app/env/public', () => ({
	PUBLIC_COUNTRIES_EU: 'NL,DE,FR',
	PUBLIC_COUNTRIES_WORLD: 'US'
}))

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
	return new Request('http://localhost/api/checkout', {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...headers },
		body: JSON.stringify(body),
	})
}

async function callPOST(body: unknown, headers: Record<string, string> = {}) {
	const { POST } = await import('./+server.js')
	const request = makeRequest(body, headers)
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

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('B25 /api/checkout', () => {
	beforeEach(() => {
		vi.resetModules()
		mockSessionCreate.mockResolvedValue({ url: 'https://checkout.stripe.com/fake' })
		mockSessionCreate.mockClear()
		mockLoadProduct.mockResolvedValue(PRODUCT_FIXTURE)
		mockLoadProduct.mockClear()
	})

	it('AC1: missing product field → HTTP 400 "Missing product"', async () => {
		const res = await callPOST({})
		expect(res.status).toBe(400)
		const text = await res.text()
		expect(text.toLowerCase()).toContain('missing product')
	})

	it('AC2: unknown product slug → HTTP 400 "Not a valid product"', async () => {
		mockLoadProduct.mockResolvedValueOnce(undefined)
		const res = await callPOST({ product: 'nonexistent-product' })
		expect(res.status).toBe(400)
		const text = await res.text()
		expect(text.toLowerCase()).toContain('not a valid product')
	})

	it('AC3: valid product, no region header → HTTP 400 "Missing region"; Stripe not called', async () => {
		const res = await callPOST({ product: 'test-product' })
		expect(res.status).toBe(400)
		const text = await res.text()
		expect(text.toLowerCase()).toContain('missing region')
		expect(mockSessionCreate).not.toHaveBeenCalled()
	})

	it('AC4: valid product, NL region → HTTP 200; unit_amount=priceIncl, tax_behavior="inclusive"', async () => {
		const res = await callPOST({ product: 'test-product' }, { 'x-vercel-ip-country': 'NL' })
		expect(res.status).toBe(200)
		const data = await res.json()
		expect(data.url).toBe('https://checkout.stripe.com/fake')
		expect(mockSessionCreate).toHaveBeenCalledOnce()
		const callArgs = mockSessionCreate.mock.calls[0][0] as {
			line_items: Array<{ price_data: { unit_amount: number; tax_behavior: string } }>
		}
		expect(callArgs.line_items[0].price_data.unit_amount).toBe(2695)
		expect(callArgs.line_items[0].price_data.tax_behavior).toBe('inclusive')
	})

	it('AC5: valid product, DE region (EU non-NL) → unit_amount=priceIncl, tax_behavior="inclusive"', async () => {
		const res = await callPOST({ product: 'test-product' }, { 'x-vercel-ip-country': 'DE' })
		expect(res.status).toBe(200)
		const callArgs = mockSessionCreate.mock.calls[0][0] as {
			line_items: Array<{ price_data: { unit_amount: number; tax_behavior: string } }>
		}
		expect(callArgs.line_items[0].price_data.unit_amount).toBe(2695)
		expect(callArgs.line_items[0].price_data.tax_behavior).toBe('inclusive')
	})

	it('AC6: valid product, US region (World) → unit_amount=priceExcl, tax_behavior="exclusive"', async () => {
		const res = await callPOST({ product: 'test-product' }, { 'x-vercel-ip-country': 'US' })
		expect(res.status).toBe(200)
		const callArgs = mockSessionCreate.mock.calls[0][0] as {
			line_items: Array<{ price_data: { unit_amount: number; tax_behavior: string } }>
		}
		expect(callArgs.line_items[0].price_data.unit_amount).toBe(2227)
		expect(callArgs.line_items[0].price_data.tax_behavior).toBe('exclusive')
	})

	it('AC7: product.status="coming-soon" → metadata.isPreorder="true"', async () => {
		mockLoadProduct.mockResolvedValueOnce({ ...PRODUCT_FIXTURE, status: 'coming-soon' })
		const res = await callPOST({ product: 'test-product' }, { 'x-vercel-ip-country': 'NL' })
		expect(res.status).toBe(200)
		const callArgs = mockSessionCreate.mock.calls[0][0] as { metadata: Record<string, string> }
		expect(callArgs.metadata.isPreorder).toBe('true')
	})

	it('AC7: product.status="available" → metadata.isPreorder="false"', async () => {
		const res = await callPOST({ product: 'test-product' }, { 'x-vercel-ip-country': 'NL' })
		expect(res.status).toBe(200)
		const callArgs = mockSessionCreate.mock.calls[0][0] as { metadata: Record<string, string> }
		expect(callArgs.metadata.isPreorder).toBe('false')
	})

	it('refuses a product that is sold out', async () => {
		mockLoadProduct.mockResolvedValueOnce({ ...PRODUCT_FIXTURE, status: 'sold-out' })
		const res = await callPOST({ product: 'test-product' }, { 'x-vercel-ip-country': 'NL' })
		expect(res.status).toBe(409)
		expect(mockSessionCreate).not.toHaveBeenCalled()
	})

	it('AC8: shipping tax_behavior is "inclusive" for EU regions', async () => {
		const res = await callPOST({ product: 'test-product' }, { 'x-vercel-ip-country': 'NL' })
		expect(res.status).toBe(200)
		const callArgs = mockSessionCreate.mock.calls[0][0] as {
			shipping_options: Array<{ shipping_rate_data: { tax_behavior: string } }>
		}
		expect(callArgs.shipping_options[0].shipping_rate_data.tax_behavior).toBe('inclusive')
	})

	it('AC8: shipping tax_behavior is "exclusive" for non-EU regions', async () => {
		const res = await callPOST({ product: 'test-product' }, { 'x-vercel-ip-country': 'US' })
		expect(res.status).toBe(200)
		const callArgs = mockSessionCreate.mock.calls[0][0] as {
			shipping_options: Array<{ shipping_rate_data: { tax_behavior: string } }>
		}
		expect(callArgs.shipping_options[0].shipping_rate_data.tax_behavior).toBe('exclusive')
	})

	it.each([
		['EU', 'NL', '895', ['DE', 'FR']],
		['NL', 'US', '695', ['NL']],
		['World', 'NL', '1295', ['US']]
	])('charges %s shipping for a visitor in %s and only takes addresses there', async (region, country, amount, countries) => {
		const res = await callPOST({ product: 'test-product', region }, { 'x-vercel-ip-country': country })
		expect(res.status).toBe(200)
		const args = mockSessionCreate.mock.calls[0][0]
		expect(args.shipping_options[0].shipping_rate_data.fixed_amount.amount).toBe(Number(amount))
		expect(args.shipping_address_collection.allowed_countries).toEqual(countries)
	})

	it('without a chosen region, only takes addresses in the region of the visitor', async () => {
		await callPOST({ product: 'test-product' }, { 'x-vercel-ip-country': 'DE' })
		const args = mockSessionCreate.mock.calls[0][0]
		expect(args.shipping_address_collection.allowed_countries).toEqual(['DE', 'FR'])
	})

	it('refuses an unknown region', async () => {
		const res = await callPOST({ product: 'test-product', region: 'Mars' }, { 'x-vercel-ip-country': 'NL' })
		expect(res.status).toBe(400)
		expect(mockSessionCreate).not.toHaveBeenCalled()
	})
})
