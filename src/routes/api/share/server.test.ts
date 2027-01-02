/**
 * B25: /api/share (POST + DELETE) — failing tests (red step)
 *
 * AC35  Missing offer field → HTTP 400
 * AC36  offer too short (< 10 chars) → HTTP 400; db.insert not called
 * AC37  Valid minimal body → HTTP 200 { id: "test1234" }; db.insert called with { id, offer }
 * AC38  hostDeviceId + targetDeviceId present → db.delete called for device-pair cleanup; db.insert still succeeds
 * AC39  Stale session cleanup: db.delete called with time-based condition on every POST
 * AC40  DELETE missing hostDeviceId → HTTP 400
 * AC41  DELETE valid hostDeviceId → HTTP 200 { ok: true }; db.delete called
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// nanoid mock
// ---------------------------------------------------------------------------
vi.mock('nanoid', () => ({
	nanoid: vi.fn(() => 'test1234'),
}))

// ---------------------------------------------------------------------------
// DB mock — chainable; tracks call count so tests can distinguish multiple
// db.delete calls (stale cleanup vs device-pair cleanup).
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

// Each call to db.delete() returns a fresh chain so we can inspect them independently
const deleteChains: ChainMock[] = []
const dbInsertChain = makeChain()

const mockDb = {
	insert: vi.fn(() => dbInsertChain),
	update: vi.fn(() => makeChain()),
	delete: vi.fn(() => {
		const chain = makeChain()
		deleteChains.push(chain)
		return chain
	}),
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

function makePostRequest(body: unknown) {
	return new Request('http://localhost/api/share', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	})
}

function makeDeleteRequest(body: unknown) {
	return new Request('http://localhost/api/share', {
		method: 'DELETE',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	})
}

async function callPOST(body: unknown) {
	const { POST } = await import('./+server.js')
	const request = makePostRequest(body)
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

async function callDELETE(body: unknown) {
	const { DELETE } = await import('./+server.js')
	const request = makeDeleteRequest(body)
	try {
		return await DELETE({ request } as Parameters<typeof DELETE>[0])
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

describe('B25 /api/share POST', () => {
	beforeEach(() => {
		vi.resetModules()
		mockDb.insert.mockClear()
		mockDb.delete.mockClear()
		deleteChains.length = 0
		;(dbInsertChain.values as ReturnType<typeof vi.fn>).mockClear()
		;(dbInsertChain.onConflictDoNothing as ReturnType<typeof vi.fn>).mockClear()
	})

	it('AC35: missing offer field → HTTP 400', async () => {
		const res = await callPOST({})
		expect(res.status).toBe(400)
	})

	it('AC36: offer too short (< 10 chars) → HTTP 400; db.insert not called', async () => {
		const res = await callPOST({ offer: 'short' })
		expect(res.status).toBe(400)
		expect(mockDb.insert).not.toHaveBeenCalled()
	})

	it('AC37: valid minimal body → HTTP 200 { id: "test1234" }; db.insert called', async () => {
		const offer = 'a'.repeat(50)
		const res = await callPOST({ offer })
		expect(res.status).toBe(200)
		const data = await res.json()
		expect(data).toEqual({ id: 'test1234' })
		expect(mockDb.insert).toHaveBeenCalled()
		const insertValues = (dbInsertChain.values as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(insertValues.id).toBe('test1234')
		expect(insertValues.offer).toBe(offer)
	})

	it('AC38: hostDeviceId + targetDeviceId present → db.delete called for device-pair cleanup; insert still succeeds', async () => {
		const offer = 'a'.repeat(50)
		const res = await callPOST({
			offer,
			hostDeviceId: 'host-device-12345',
			targetDeviceId: 'target-device-678',
		})
		expect(res.status).toBe(200)
		// At least 2 db.delete calls: stale cleanup + device-pair cleanup
		expect(mockDb.delete.mock.calls.length).toBeGreaterThanOrEqual(2)
		expect(mockDb.insert).toHaveBeenCalled()
	})

	it('AC39: stale session cleanup: db.delete called on every POST regardless of device IDs', async () => {
		// POST without device IDs — only stale cleanup should fire (1 delete call)
		const res = await callPOST({ offer: 'a'.repeat(50) })
		expect(res.status).toBe(200)
		expect(mockDb.delete).toHaveBeenCalled()
		// The first (and only) delete chain should have .where() called on it
		expect(deleteChains.length).toBeGreaterThanOrEqual(1)
		expect(deleteChains[0].where).toHaveBeenCalled()
	})
})

describe('B25 /api/share DELETE', () => {
	beforeEach(() => {
		vi.resetModules()
		mockDb.delete.mockClear()
		deleteChains.length = 0
	})

	it('AC40: missing hostDeviceId → HTTP 400', async () => {
		const res = await callDELETE({})
		expect(res.status).toBe(400)
	})

	it('AC41: valid hostDeviceId → HTTP 200 { ok: true }; db.delete called', async () => {
		const res = await callDELETE({ hostDeviceId: 'device-abc-def-12345' })
		expect(res.status).toBe(200)
		const data = await res.json()
		expect(data).toEqual({ ok: true })
		expect(mockDb.delete).toHaveBeenCalled()
	})
})
