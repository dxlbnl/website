/**
 * B25: /api/subscribe — failing tests (red step)
 *
 * AC9   Invalid email → HTTP 400, body contains "Invalid input"; contacts.create not called
 * AC10  Missing email field → HTTP 400; contacts.create not called
 * AC11  Valid email, no firstName → HTTP 200 { ok: true }; contacts.create called with email+unsubscribed:false
 * AC12  Valid email + firstName → HTTP 200; contacts.create called with firstName
 * AC13  firstName > 255 chars → HTTP 400
 * AC14  Resend API returns error → HTTP 500, body contains "Failed to subscribe"
 * AC15  RESEND_SEGMENT_ID set → contacts.create called with segments array containing that id
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// Resend mock
// ---------------------------------------------------------------------------
const mockContactsCreate = vi.fn().mockResolvedValue({ error: null })
const mockEmailsSend = vi.fn().mockResolvedValue({ data: { id: 'email-123' }, error: null })
const mockResendInstance = {
	contacts: { create: mockContactsCreate },
	emails: { send: mockEmailsSend },
}
vi.mock('resend', () => ({
	Resend: class {
		contacts = mockResendInstance.contacts
		emails = mockResendInstance.emails
	},
}))

// ---------------------------------------------------------------------------
// Env mock (RESEND_SEGMENT_ID is empty by default; overridden in AC15 test)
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
// Helper
// ---------------------------------------------------------------------------

async function callPOST(body: unknown) {
	const { POST } = await import('./+server.js')
	const request = new Request('http://localhost/api/subscribe', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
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
			const message = err.body?.message ?? ''
			return new Response(message, { status: err.status })
		}
		throw e
	}
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('B25 /api/subscribe', () => {
	beforeEach(() => {
		vi.resetModules()
		mockContactsCreate.mockResolvedValue({ error: null })
		mockContactsCreate.mockClear()
		mockEmailsSend.mockClear()
	})

	it('AC9: invalid email → HTTP 400 "Invalid input"; contacts.create not called', async () => {
		const res = await callPOST({ email: 'not-an-email' })
		expect(res.status).toBe(400)
		const text = await res.text()
		expect(text.toLowerCase()).toContain('invalid input')
		expect(mockContactsCreate).not.toHaveBeenCalled()
	})

	it('AC10: missing email field → HTTP 400; contacts.create not called', async () => {
		const res = await callPOST({})
		expect(res.status).toBe(400)
		expect(mockContactsCreate).not.toHaveBeenCalled()
	})

	it('AC11: valid email, no firstName → HTTP 200 { ok: true }; contacts.create called with unsubscribed:false', async () => {
		const res = await callPOST({ email: 'user@example.com' })
		expect(res.status).toBe(200)
		const data = await res.json()
		expect(data).toEqual({ ok: true })
		expect(mockContactsCreate).toHaveBeenCalledOnce()
		const args = mockContactsCreate.mock.calls[0][0] as Record<string, unknown>
		expect(args.email).toBe('user@example.com')
		expect(args.unsubscribed).toBe(false)
		// firstName should be absent or undefined
		expect(args.firstName === undefined || args.firstName === null).toBe(true)
	})

	it('AC12: valid email + firstName → HTTP 200; contacts.create called with firstName', async () => {
		const res = await callPOST({ email: 'user@example.com', firstName: 'Alice' })
		expect(res.status).toBe(200)
		expect(mockContactsCreate).toHaveBeenCalledOnce()
		const args = mockContactsCreate.mock.calls[0][0] as Record<string, unknown>
		expect(args.firstName).toBe('Alice')
	})

	it('AC13: firstName > 255 chars → HTTP 400', async () => {
		const res = await callPOST({ email: 'user@example.com', firstName: 'A'.repeat(256) })
		expect(res.status).toBe(400)
	})

	it('AC14: Resend API returns error → HTTP 500 "Failed to subscribe"', async () => {
		mockContactsCreate.mockResolvedValueOnce({ error: { name: 'validation_error', message: 'bad' } })
		const res = await callPOST({ email: 'user@example.com' })
		expect(res.status).toBe(500)
		const text = await res.text()
		expect(text.toLowerCase()).toContain('failed to subscribe')
	})

	it('AC15: RESEND_SEGMENT_ID set → contacts.create called with segments array', async () => {
		// Re-mock env with a non-empty RESEND_SEGMENT_ID
		vi.doMock('$env/static/private', () => ({
			STRIPE_SECRET_KEY: 'sk_test_fake',
			STRIPE_WEBHOOK_SECRET: 'whsec_test',
			RESEND_API_KEY: 're_test_fake',
			RESEND_FROM: 'DEXTERLABS <hello@dxlb.nl>',
			RESEND_REPLY_TO: '',
			RESEND_ADMIN_EMAIL: '',
			RESEND_SEGMENT_ID: 'seg_test_abc123',
			RESEND_WEBHOOK_SECRET: 'dGVzdC13ZWJob29rLXNlY3JldC0zMmJ5dGVz',
			SHIPPING_PRICE_NL: '695',
			SHIPPING_PRICE_EU: '895',
			SHIPPING_PRICE_WORLD: '1295',
		}))
		const { POST } = await import('./+server.js')
		const request = new Request('http://localhost/api/subscribe', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ email: 'user@example.com' }),
		})
		try {
			await POST({ request } as Parameters<typeof POST>[0])
		} catch (_) {
			// ignore sveltekit errors
		}
		expect(mockContactsCreate).toHaveBeenCalledOnce()
		const args = mockContactsCreate.mock.calls[0][0] as { segments?: Array<{ id: string }> }
		expect(args.segments).toBeDefined()
		expect(Array.isArray(args.segments)).toBe(true)
		expect(args.segments![0].id).toBe('seg_test_abc123')
	})
})
