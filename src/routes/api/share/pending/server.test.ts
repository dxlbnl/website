/**
 * B25: /api/share/pending (GET) — failing tests (red step)
 *
 * AC55  Missing `for` query param → HTTP 400
 * AC56  `for` too short (< 10 chars) → HTTP 400
 * AC57  No sessions in DB → HTTP 200 { invite: null, hosting: null, nearby: [] }
 * AC58  Directed invite present → response includes invite with { id, hostName, hostDeviceId }
 * AC59  Nearby filter excludes own sessions (hostDeviceId === forDevice filtered out)
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ---------------------------------------------------------------------------
// DB mock — the handler makes 3 sequential db.select() calls:
//   1. directedInvite
//   2. hosting
//   3. nearby
//
// We use a call-index approach: selectResults[callIndex] is returned per call.
// ---------------------------------------------------------------------------
type ChainMock = Record<string, unknown>

function makeChain(resolved: unknown = undefined): ChainMock {
	const chain: ChainMock = {}
	for (const m of [
		'insert', 'update', 'delete', 'select', 'from', 'where', 'set',
		'values', 'onConflictDoNothing', 'orderBy', 'limit',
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

let selectCallIndex = 0
let selectResults: unknown[][] = []

const mockDb = {
	insert: vi.fn(() => makeChain()),
	update: vi.fn(() => makeChain()),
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
// Helper
// ---------------------------------------------------------------------------

async function callGET(queryParams: Record<string, string>, headers: Record<string, string> = {}) {
	const { GET } = await import('./+server.js')
	const url = new URL('http://localhost/api/share/pending')
	for (const [k, v] of Object.entries(queryParams)) {
		url.searchParams.set(k, v)
	}
	const request = new Request(url.toString(), { headers })
	try {
		return await GET({ url, request } as Parameters<typeof GET>[0])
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

describe('B25 /api/share/pending GET', () => {
	beforeEach(() => {
		vi.resetModules()
		selectCallIndex = 0
		selectResults = []
		mockDb.select.mockClear()
	})

	it('AC55: missing `for` query param → HTTP 400', async () => {
		const res = await callGET({})
		expect(res.status).toBe(400)
	})

	it('AC56: `for` too short (< 10 chars) → HTTP 400', async () => {
		const res = await callGET({ for: 'abc' })
		expect(res.status).toBe(400)
	})

	it('AC57: no sessions in DB → HTTP 200 { invite: null, hosting: null, nearby: [] }', async () => {
		// All 3 select calls return []
		selectResults = [[], [], []]
		const res = await callGET({ for: 'device-abc-def-12345' })
		expect(res.status).toBe(200)
		const data = await res.json()
		expect(data.invite).toBeNull()
		expect(data.hosting).toBeNull()
		expect(data.nearby).toEqual([])
	})

	it('AC58: directed invite present → response includes invite { id, hostName, hostDeviceId }', async () => {
		const inviteRow = { id: 'sess1', hostName: 'Alice', hostDeviceId: 'host-dev-12345' }
		// directedInvite returns a row; hosting=[]; nearby=[]
		selectResults = [[inviteRow], [], []]
		const res = await callGET({ for: 'device-abc-def-12345' })
		expect(res.status).toBe(200)
		const data = await res.json()
		expect(data.invite).toEqual(inviteRow)
	})

	it('AC59: nearby filter excludes own sessions (hostDeviceId === forDevice filtered out)', async () => {
		const forDevice = 'device-abc-def-12345'
		const ownRow = { id: 'own1', hostName: 'Me', hostDeviceId: forDevice }
		const otherRow = { id: 'other1', hostName: 'Them', hostDeviceId: 'other-host-99999' }
		// directedInvite=[]; hosting=[]; nearby=[ownRow, otherRow]
		selectResults = [[], [], [ownRow, otherRow]]
		const res = await callGET({ for: forDevice })
		expect(res.status).toBe(200)
		const data = await res.json()
		// Own session must be filtered out
		const ids = (data.nearby as Array<{ id: string }>).map((n) => n.id)
		expect(ids).not.toContain('own1')
		expect(ids).toContain('other1')
	})

	it('an open session is offered as nearby, never as an invite', async () => {
		const openRow = { id: 'open1', hostName: 'Them', hostDeviceId: 'other-host-99999' }
		selectResults = [[], [], [openRow]]
		const data = await (await callGET({ for: 'device-abc-def-12345' })).json()
		expect(data.invite).toBeNull()
		expect(data.nearby).toEqual([openRow])
		expect(mockDb.select).toHaveBeenCalledTimes(3)
	})
})
