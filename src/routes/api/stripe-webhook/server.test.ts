/**
 * B25: /api/stripe-webhook — failing tests (red step)
 *
 * AC16  Missing Stripe-Signature header → HTTP 400, "Missing stripe-signature header"; constructEvent not called
 * AC17  Invalid signature (constructEvent throws) → HTTP 400, "Invalid webhook signature"
 * AC18  checkout.session.completed, payment_status="paid" → HTTP 200; db.insert called with status:"paid", isPreorder:false
 * AC19  checkout.session.completed, payment_status="unpaid" → db.insert called with status:"pending"
 * AC20  checkout.session.completed with email → resend.emails.send called with to:email, subject:"Order received - DEXTERLABS"
 * AC21  checkout.session.completed, no customer email → db.insert called; emails.send NOT called
 * AC22  emails.send returns id → db.update called with { resendEmailId: 'email-abc' }
 * AC23  checkout.session.async_payment_succeeded → db.update called with { status: 'paid' }
 * AC24  checkout.session.async_payment_failed → db.update called with { status: 'failed' }
 * AC25  Unknown event type → HTTP 200; db.insert and db.update NOT called
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// DB mock
// ---------------------------------------------------------------------------
type ChainMock = Record<string, unknown>

function makeChain(resolved: unknown = undefined): ChainMock {
	const chain: ChainMock = {}
	for (const m of ['insert', 'update', 'delete', 'select', 'from', 'where', 'set', 'values', 'onConflictDoNothing', 'limit']) {
		chain[m] = vi.fn(() => chain)
	}
	Object.defineProperty(chain, 'then', {
		get() {
			return (resolve: (v: unknown) => unknown) => Promise.resolve(resolved).then(resolve)
		},
	})
	return chain
}

const savedOrders = vi.fn(() => [{ id: 1, productId: 'test-product' }] as unknown[])
const changedOrders = vi.fn(() => [{ productId: 'test-product' }] as unknown[])
const dbInsertChain = makeChain()
const dbUpdateChain = makeChain()
const dbDeleteChain = makeChain()

dbInsertChain.returning = async () => savedOrders()
dbUpdateChain.returning = async () => changedOrders()

const mockDb = {
	transaction: vi.fn((run: (tx: unknown) => unknown) => run(mockDb)),
	insert: vi.fn(() => dbInsertChain),
	update: vi.fn(() => dbUpdateChain),
	delete: vi.fn(() => dbDeleteChain),
	select: vi.fn(() => makeChain([])),
}

vi.mock('#lib/server/db/index.ts', () => ({ db: mockDb }))

// ---------------------------------------------------------------------------
// Stripe mock
// ---------------------------------------------------------------------------
const mockConstructEvent = vi.fn()
const mockSessionCreate = vi.fn().mockResolvedValue({ url: 'https://checkout.stripe.com/fake' })
const mockStripeInstance = {
	checkout: { sessions: { create: mockSessionCreate } },
	webhooks: { constructEvent: mockConstructEvent },
}
vi.mock('stripe', () => ({
	default: class {
		checkout = mockStripeInstance.checkout
		webhooks = mockStripeInstance.webhooks
	},
}))

// ---------------------------------------------------------------------------
// Resend mock
// ---------------------------------------------------------------------------
const mockEmailsSend = vi.fn().mockResolvedValue({ data: { id: 'email-123' }, error: null })
const mockResendInstance = {
	contacts: { create: vi.fn().mockResolvedValue({ error: null }) },
	emails: { send: mockEmailsSend },
}
vi.mock('resend', () => ({
	Resend: class {
		contacts = mockResendInstance.contacts
		emails = mockResendInstance.emails
	},
}))

// ---------------------------------------------------------------------------
// Email render mock
// ---------------------------------------------------------------------------
vi.mock('#lib/email/render.ts', () => ({
	renderOrderEmail: vi.fn(() => '<html>fake-email</html>'),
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

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const BASE_SESSION = {
	id: 'cs_test_123',
	payment_status: 'paid',
	metadata: { productId: 'test-product', isPreorder: 'false' },
	customer_details: { email: 'buyer@example.com', name: 'Alice' },
	amount_total: 2695,
	currency: 'eur',
	collected_information: { shipping_details: null },
}

function makeEvent(type: string, sessionOverrides: Record<string, unknown> = {}) {
	return {
		type,
		data: { object: { ...BASE_SESSION, ...sessionOverrides } },
	}
}

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

async function callPOST(body: string, headers: Record<string, string> = {}) {
	const { POST } = await import('./+server.js')
	const request = new Request('http://localhost/api/stripe-webhook', {
		method: 'POST',
		headers: { 'content-type': 'text/plain', ...headers },
		body,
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
			const message = err.body?.message ?? ''
			return new Response(message, { status: err.status })
		}
		throw e
	}
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('B25 /api/stripe-webhook', () => {
	beforeEach(() => {
		vi.resetModules()
		mockConstructEvent.mockReset()
		mockEmailsSend.mockResolvedValue({ data: { id: 'email-123' }, error: null })
		mockEmailsSend.mockClear()
		mockDb.insert.mockClear()
		mockDb.update.mockClear()
		mockDb.delete.mockClear()
		;(dbInsertChain.values as ReturnType<typeof vi.fn>).mockClear()
		;(dbInsertChain.onConflictDoNothing as ReturnType<typeof vi.fn>).mockClear()
		;(dbUpdateChain.set as ReturnType<typeof vi.fn>).mockClear()
		;(dbUpdateChain.where as ReturnType<typeof vi.fn>).mockClear()
	})

	it('AC16: missing Stripe-Signature header → HTTP 400; constructEvent not called', async () => {
		const res = await callPOST('{}')
		expect(res.status).toBe(400)
		const text = await res.text()
		expect(text.toLowerCase()).toContain('missing stripe-signature header')
		expect(mockConstructEvent).not.toHaveBeenCalled()
	})

	it('AC17: constructEvent throws → HTTP 400 "Invalid webhook signature"', async () => {
		mockConstructEvent.mockImplementation(() => {
			throw new Error('No signatures found')
		})
		const res = await callPOST('{}', { 'stripe-signature': 'bad-sig' })
		expect(res.status).toBe(400)
		const text = await res.text()
		expect(text.toLowerCase()).toContain('invalid webhook signature')
	})

	it('AC18: checkout.session.completed, payment_status="paid" → HTTP 200; db.insert with status:"paid", isPreorder:false', async () => {
		const event = makeEvent('checkout.session.completed')
		mockConstructEvent.mockReturnValue(event)
		const res = await callPOST(JSON.stringify(event.data.object), { 'stripe-signature': 'v1,sig' })
		expect(res.status).toBe(200)
		expect(mockDb.insert).toHaveBeenCalled()
		const insertValues = (dbInsertChain.values as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(insertValues.stripeSessionId).toBe('cs_test_123')
		expect(insertValues.productId).toBe('test-product')
		expect(insertValues.status).toBe('paid')
		expect(insertValues.isPreorder).toBe(false)
	})

	it('AC19: checkout.session.completed, payment_status="unpaid" → db.insert with status:"pending"', async () => {
		const event = makeEvent('checkout.session.completed', { payment_status: 'unpaid' })
		mockConstructEvent.mockReturnValue(event)
		const res = await callPOST(JSON.stringify(event.data.object), { 'stripe-signature': 'v1,sig' })
		expect(res.status).toBe(200)
		const insertValues = (dbInsertChain.values as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(insertValues.status).toBe('pending')
	})

	it('AC20: checkout.session.completed with email → emails.send called with correct to and subject', async () => {
		const event = makeEvent('checkout.session.completed')
		mockConstructEvent.mockReturnValue(event)
		await callPOST(JSON.stringify(event.data.object), { 'stripe-signature': 'v1,sig' })
		expect(mockEmailsSend).toHaveBeenCalled()
		const sendArgs = mockEmailsSend.mock.calls[0][0] as Record<string, unknown>
		expect(sendArgs.to).toBe('buyer@example.com')
		expect(sendArgs.subject).toBe('Order received - DEXTERLABS')
		const { renderOrderEmail } = await import('#lib/email/render.ts')
		expect(vi.mocked(renderOrderEmail).mock.lastCall?.[0].orderLink).toContain(
			'/order/status/?key=cs_test_123.'
		)
	})

	it('AC21: checkout.session.completed with no customer email → db.insert called; emails.send NOT called', async () => {
		const event = makeEvent('checkout.session.completed', {
			customer_details: { email: null, name: null },
		})
		mockConstructEvent.mockReturnValue(event)
		const res = await callPOST(JSON.stringify(event.data.object), { 'stripe-signature': 'v1,sig' })
		expect(res.status).toBe(200)
		expect(mockDb.insert).toHaveBeenCalled()
		expect(mockEmailsSend).not.toHaveBeenCalled()
	})

	it('AC22: emails.send returns id → db.update called with { resendEmailId: "email-abc" }', async () => {
		mockEmailsSend.mockResolvedValueOnce({ data: { id: 'email-abc' }, error: null })
		const event = makeEvent('checkout.session.completed')
		mockConstructEvent.mockReturnValue(event)
		await callPOST(JSON.stringify(event.data.object), { 'stripe-signature': 'v1,sig' })
		expect(dbUpdateChain.set).toHaveBeenCalledWith({ resendEmailId: 'email-abc' })
	})

	it('AC23: checkout.session.async_payment_succeeded → HTTP 200; db.update with { status: "paid" }', async () => {
		const event = makeEvent('checkout.session.async_payment_succeeded', { id: 'cs_async_1' })
		mockConstructEvent.mockReturnValue(event)
		const res = await callPOST(JSON.stringify(event.data.object), { 'stripe-signature': 'v1,sig' })
		expect(res.status).toBe(200)
		expect(mockDb.update).toHaveBeenCalled()
		const setArgs = (dbUpdateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(setArgs.status).toBe('paid')
	})

	it('AC24: checkout.session.async_payment_failed → db.update with { status: "failed" }', async () => {
		const event = makeEvent('checkout.session.async_payment_failed')
		mockConstructEvent.mockReturnValue(event)
		const res = await callPOST(JSON.stringify(event.data.object), { 'stripe-signature': 'v1,sig' })
		expect(res.status).toBe(200)
		expect(mockDb.update).toHaveBeenCalled()
		const setArgs = (dbUpdateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(setArgs.status).toBe('failed')
	})

	const stockChanges = () =>
		(dbUpdateChain.set as ReturnType<typeof vi.fn>).mock.calls.filter(([set]) => 'stock' in set)

	it.each([
		['checkout.session.completed', savedOrders],
		['checkout.session.async_payment_failed', changedOrders],
	])('changes the stock once for %s, also when Stripe repeats it', async (type, result) => {
		mockConstructEvent.mockReturnValue(makeEvent(type))
		await callPOST('{}', { 'stripe-signature': 'v1,sig' })
		expect(stockChanges()).toHaveLength(1)

		result.mockReturnValueOnce([])
		await callPOST('{}', { 'stripe-signature': 'v1,sig' })
		expect(stockChanges()).toHaveLength(1)
	})

	it('AC25: unknown event type → HTTP 200; db.insert and db.update NOT called', async () => {
		const event = makeEvent('payment_intent.created')
		mockConstructEvent.mockReturnValue(event)
		const res = await callPOST(JSON.stringify(event.data.object), { 'stripe-signature': 'v1,sig' })
		expect(res.status).toBe(200)
		expect(mockDb.insert).not.toHaveBeenCalled()
		expect(mockDb.update).not.toHaveBeenCalled()
	})
})
