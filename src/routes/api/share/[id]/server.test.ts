/**
 * B25: /api/share/[id] (GET, PUT, PATCH) — failing tests (red step)
 *
 * AC42  GET unknown session ID → HTTP 404
 * AC43  GET known session → HTTP 200 with session fields (id not exposed)
 * AC44  PUT unknown session → HTTP 404
 * AC45  PUT invalid body (missing answer) → HTTP 400
 * AC46  PUT answer too short → HTTP 400
 * AC47  PUT session directed to different device → HTTP 403
 * AC48  PUT session already approved → HTTP 409 "already connected"
 * AC49  PUT session busy (answer pending, not approved/denied) → HTTP 409 "awaiting approval"
 * AC50  PUT valid answer → HTTP 200 { ok: true }; db.update called with answer, peerName, denied:false
 * AC51  PATCH approve → HTTP 200; db.update called with { approved: true }
 * AC52  PATCH deny → HTTP 200; db.update called with { denied: true }
 * AC53  PATCH both approved+denied → HTTP 400 (Zod refine)
 * AC54  PATCH offer update → HTTP 200; db.update called with { offer, answer:null, approved:false, denied:false }
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// DB mock — db.select returns configurable rows; db.update/delete are chainable
// ---------------------------------------------------------------------------
type ChainMock = Record<string, unknown>

function makeChain(resolved: unknown = undefined): ChainMock {
	const chain: ChainMock = {}
	for (const m of [
		'insert', 'update', 'delete', 'select', 'from', 'where', 'set',
		'values', 'onConflictDoNothing', 'limit',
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

// The handler calls db.select() twice per request (cleanup + getSession).
// We use a call-index approach so each call returns the right result.
let selectCallIndex = 0
let selectResults: unknown[][] = []

const dbUpdateChain = makeChain()

const mockDb = {
	insert: vi.fn(() => makeChain()),
	update: vi.fn(() => dbUpdateChain),
	delete: vi.fn(() => makeChain()),
	select: vi.fn(() => {
		const result = selectResults[selectCallIndex] ?? []
		selectCallIndex++
		return makeChain(result)
	}),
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
// Session fixture
// ---------------------------------------------------------------------------
const BASE_SESSION = {
	id: 'sess1234',
	offer: 'offer-data',
	hostName: 'Alice',
	hostDeviceId: 'hdev-12345',
	targetDeviceId: null as string | null,
	answer: null as string | null,
	peerName: null,
	guestDeviceId: null as string | null,
	approved: false,
	denied: false,
	ip: '127.0.0.1',
	createdAt: new Date(),
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Configure db.select results for the handler.
 * cleanupOldSessions() uses db.delete (not db.select).
 * getSession() is the only db.select call — it must come first.
 * Every handler (GET/PUT/PATCH) calls cleanupOldSessions + getSession,
 * so each test needs exactly one select result: the session row (or []).
 */
function setSession(session: typeof BASE_SESSION | null) {
	selectResults = [session ? [session] : []]
}

async function callGET(id: string) {
	const { GET } = await import('./+server.js')
	try {
		return await GET({ params: { id } } as Parameters<typeof GET>[0])
	} catch (e: unknown) {
		if (e && typeof e === 'object' && 'status' in e) {
			const err = e as { status: number; body?: { message?: string } }
			return new Response(err.body?.message ?? '', { status: err.status })
		}
		throw e
	}
}

async function callPUT(id: string, body: unknown) {
	const { PUT } = await import('./+server.js')
	const request = new Request(`http://localhost/api/share/${id}`, {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	})
	try {
		return await PUT({ params: { id }, request } as Parameters<typeof PUT>[0])
	} catch (e: unknown) {
		if (e && typeof e === 'object' && 'status' in e) {
			const err = e as { status: number; body?: { message?: string } }
			return new Response(err.body?.message ?? '', { status: err.status })
		}
		throw e
	}
}

async function callPATCH(id: string, body: unknown) {
	const { PATCH } = await import('./+server.js')
	const request = new Request(`http://localhost/api/share/${id}`, {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body),
	})
	try {
		return await PATCH({ params: { id }, request } as Parameters<typeof PATCH>[0])
	} catch (e: unknown) {
		if (e && typeof e === 'object' && 'status' in e) {
			const err = e as { status: number; body?: { message?: string } }
			return new Response(err.body?.message ?? '', { status: err.status })
		}
		throw e
	}
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('B25 /api/share/[id] GET', () => {
	beforeEach(() => {
		vi.resetModules()
		selectCallIndex = 0
		selectResults = []
		mockDb.select.mockClear()
		mockDb.update.mockClear()
		;(dbUpdateChain.set as ReturnType<typeof vi.fn>).mockClear()
		;(dbUpdateChain.where as ReturnType<typeof vi.fn>).mockClear()
	})

	it('AC42: unknown session ID → HTTP 404', async () => {
		setSession(null)
		const res = await callGET('unknown1')
		expect(res.status).toBe(404)
	})

	it('AC43: known session → HTTP 200 with session fields (id not exposed)', async () => {
		setSession(BASE_SESSION)
		const res = await callGET('sess1234')
		expect(res.status).toBe(200)
		const data = await res.json()
		// Fields the handler exposes
		expect(data.offer).toBe('offer-data')
		expect(data.hostName).toBe('Alice')
		expect(data.hostDeviceId).toBe('hdev-12345')
		expect(data.answer).toBeNull()
		expect(data.peerName).toBeNull()
		expect(data.guestDeviceId).toBeNull()
		expect(data.approved).toBe(false)
		expect(data.denied).toBe(false)
		// Handler must NOT expose id
		expect('id' in data).toBe(false)
	})
})

describe('B25 /api/share/[id] PUT', () => {
	beforeEach(() => {
		vi.resetModules()
		selectCallIndex = 0
		selectResults = []
		mockDb.select.mockClear()
		mockDb.update.mockClear()
		;(dbUpdateChain.set as ReturnType<typeof vi.fn>).mockClear()
		;(dbUpdateChain.where as ReturnType<typeof vi.fn>).mockClear()
	})

	it('AC44: unknown session → HTTP 404', async () => {
		setSession(null)
		const res = await callPUT('unknown1', { answer: 'a'.repeat(50) })
		expect(res.status).toBe(404)
	})

	it('AC45: invalid body (missing answer) → HTTP 400', async () => {
		setSession(BASE_SESSION)
		const res = await callPUT('sess1234', {})
		expect(res.status).toBe(400)
	})

	it('AC46: answer too short → HTTP 400', async () => {
		setSession(BASE_SESSION)
		const res = await callPUT('sess1234', { answer: 'short' })
		expect(res.status).toBe(400)
	})

	it('AC47: session directed to different device → HTTP 403', async () => {
		setSession({ ...BASE_SESSION, targetDeviceId: 'other-device-1234' })
		const res = await callPUT('sess1234', { answer: 'a'.repeat(50), deviceId: 'my-device-56789' })
		expect(res.status).toBe(403)
	})

	it('AC48: session already approved → HTTP 409 "already connected"', async () => {
		setSession({ ...BASE_SESSION, approved: true })
		const res = await callPUT('sess1234', { answer: 'a'.repeat(50) })
		expect(res.status).toBe(409)
		const text = await res.text()
		expect(text.toLowerCase()).toContain('already connected')
	})

	it('AC49: session busy (answer pending, not approved/denied) → HTTP 409 "awaiting approval"', async () => {
		setSession({ ...BASE_SESSION, answer: 'some-answer', approved: false, denied: false })
		const res = await callPUT('sess1234', { answer: 'a'.repeat(50) })
		expect(res.status).toBe(409)
		const text = await res.text()
		expect(text.toLowerCase()).toContain('awaiting approval')
	})

	it('the waiting guest may renew its own answer', async () => {
		const guestDeviceId = 'guest-device-001234'
		setSession({ ...BASE_SESSION, answer: 'some-answer', guestDeviceId, approved: false, denied: false })
		const res = await callPUT('sess1234', { answer: 'a'.repeat(50), deviceId: guestDeviceId })
		expect(res.status).toBe(200)
	})

	it('AC50: valid answer → HTTP 200 { ok: true }; db.update with answer, peerName, denied:false', async () => {
		setSession(BASE_SESSION)
		const answer = 'a'.repeat(50)
		const res = await callPUT('sess1234', { answer, peerName: 'Bob' })
		expect(res.status).toBe(200)
		const data = await res.json()
		expect(data).toEqual({ ok: true })
		expect(mockDb.update).toHaveBeenCalled()
		const setArgs = (dbUpdateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(setArgs.answer).toBe(answer)
		expect(setArgs.peerName).toBe('Bob')
		expect(setArgs.denied).toBe(false)
	})
})

describe('B25 /api/share/[id] PATCH', () => {
	beforeEach(() => {
		vi.resetModules()
		selectCallIndex = 0
		selectResults = []
		mockDb.select.mockClear()
		mockDb.update.mockClear()
		;(dbUpdateChain.set as ReturnType<typeof vi.fn>).mockClear()
		;(dbUpdateChain.where as ReturnType<typeof vi.fn>).mockClear()
	})

	it('AC51: approve → HTTP 200; db.update with { approved: true }', async () => {
		setSession(BASE_SESSION)
		const res = await callPATCH('sess1234', { approved: true })
		expect(res.status).toBe(200)
		expect(mockDb.update).toHaveBeenCalled()
		const setArgs = (dbUpdateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(setArgs.approved).toBe(true)
	})

	it('AC52: deny → HTTP 200; db.update with { denied: true }', async () => {
		setSession(BASE_SESSION)
		const res = await callPATCH('sess1234', { denied: true })
		expect(res.status).toBe(200)
		expect(mockDb.update).toHaveBeenCalled()
		const setArgs = (dbUpdateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(setArgs.denied).toBe(true)
	})

	it('AC53: both approved and denied → HTTP 400 (Zod refine)', async () => {
		setSession(BASE_SESSION)
		const res = await callPATCH('sess1234', { approved: true, denied: true })
		expect(res.status).toBe(400)
	})

	it('AC54: offer update → HTTP 200; db.update with { offer, answer:null, approved:false, denied:false }', async () => {
		setSession(BASE_SESSION)
		const res = await callPATCH('sess1234', { offer: 'new-offer-data-here' })
		expect(res.status).toBe(200)
		expect(mockDb.update).toHaveBeenCalled()
		const setArgs = (dbUpdateChain.set as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
		expect(setArgs.offer).toBe('new-offer-data-here')
		expect(setArgs.answer).toBeNull()
		expect(setArgs.approved).toBe(false)
		expect(setArgs.denied).toBe(false)
	})
})
