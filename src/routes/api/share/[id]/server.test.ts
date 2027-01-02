/** /api/share/[id]: what each side of a session may see and do */
import { describe, it, expect, vi, beforeEach } from 'vitest'

type ChainMock = Record<string, unknown>

function makeChain(resolved: unknown = undefined): ChainMock {
	const chain: ChainMock = {}
	for (const m of ['from', 'where', 'set', 'values', 'limit', 'returning']) {
		chain[m] = vi.fn(() => chain)
	}
	Object.defineProperty(chain, 'then', {
		get() {
			return (resolve: (v: unknown) => unknown) => Promise.resolve(resolved).then(resolve)
		},
	})
	return chain
}

const OFFER = 'offer-of-bob'
const BASE = {
	id: 'sess1234',
	offer: '',
	hostName: 'Alice',
	hostDeviceId: 'hdev-12345',
	targetDeviceId: null as string | null,
	answer: null as string | null,
	peerName: null as string | null,
	guestDeviceId: null as string | null,
	approved: false,
	denied: false,
}
const WAITING = { ...BASE, offer: OFFER, peerName: 'Bob', guestDeviceId: 'guest-12345' }

let session: typeof BASE | null = null
let updated: unknown[] = []
let updateChain = makeChain()
const mockDb = {
	select: vi.fn(() => makeChain(session ? [session] : [])),
	update: vi.fn(() => (updateChain = makeChain(updated))),
	delete: vi.fn(() => makeChain()),
}

vi.mock('#lib/server/db/index.ts', () => ({ db: mockDb }))
vi.mock('#lib/server/ratelimit.ts', () => ({ rateLimit: async () => ({ blocked: false }) }))
vi.mock('$app/env/private', () => ({ STRIPE_WEBHOOK_SECRET: 'whsec_test' }))

const handlers = await import('./+server.js')
const { guestKey, hostKey, requestId } = await import('#lib/server/share-key.ts')
const HOST = hostKey('sess1234')
const GUEST = guestKey('sess1234', OFFER)

/** The status and body, also for an error. */
async function call(method: 'GET' | 'PUT' | 'PATCH' | 'DELETE', key?: string, body?: unknown) {
	const request = new Request('http://localhost/api/share/sess1234', {
		method,
		headers: key ? { 'x-share-key': key } : {},
		body: body === undefined ? undefined : JSON.stringify(body),
	})
	try {
		const handler = handlers[method] as (event: unknown) => Promise<Response>
		const res = await handler({ params: { id: 'sess1234' }, request })
		return { status: res.status, body: await res.json() }
	} catch (e) {
		const err = e as { status: number; body: { message: string } }
		return { status: err.status, body: err.body }
	}
}

beforeEach(() => {
	vi.clearAllMocks()
	session = { ...BASE }
	updated = [{ id: 'sess1234' }]
})

describe('GET', () => {
	it('unknown session → 404', async () => {
		session = null
		expect((await call('GET')).status).toBe(404)
	})

	it('without a key shows only whose session it is', async () => {
		session = { ...WAITING, approved: true, answer: 'answer-of-alice' }
		expect((await call('GET')).body).toEqual({ hostName: 'Alice', hostDeviceId: 'hdev-12345' })
	})

	it('shows the host who is waiting', async () => {
		session = { ...WAITING }
		expect((await call('GET', HOST)).body).toEqual({
			request: { id: requestId(OFFER), offer: OFFER, peerName: 'Bob', deviceId: 'guest-12345' },
			declined: false,
		})
	})

	it('gives the guest the answer only after approval', async () => {
		session = { ...WAITING, answer: 'answer-of-alice' }
		expect((await call('GET', GUEST)).body.answer).toBeNull()
		session = { ...session, approved: true }
		expect((await call('GET', GUEST)).body).toEqual({
			approved: true,
			denied: false,
			answer: 'answer-of-alice',
		})
	})

	it('refuses the key of a guest that was replaced, and of another session', async () => {
		session = { ...WAITING, offer: 'offer-of-carol' }
		expect((await call('GET', GUEST)).status).toBe(403)
		expect((await call('GET', hostKey('other123'))).status).toBe(403)
	})
})

describe('PUT', () => {
	const join = { offer: OFFER, peerName: 'Bob', deviceId: 'guest-12345' }

	it('takes the request and gives the guest its key', async () => {
		expect(await call('PUT', undefined, join)).toEqual({ status: 200, body: { key: GUEST } })
		expect(updateChain.set).toHaveBeenCalledWith(
			expect.objectContaining({ offer: OFFER, peerName: 'Bob', answer: null, denied: false })
		)
	})

	it('refuses a second guest', async () => {
		updated = []
		const res = await call('PUT', undefined, join)
		expect(res.status).toBe(409)
		expect(res.body.message).toContain('awaiting approval')
	})

	it('refuses when the session is connected, directed to another device, or the input is wrong', async () => {
		session = { ...WAITING, approved: true }
		expect((await call('PUT', undefined, join)).status).toBe(409)
		session = { ...BASE, targetDeviceId: 'someone-else-1' }
		expect((await call('PUT', undefined, join)).status).toBe(403)
		session = { ...BASE }
		expect((await call('PUT', undefined, { offer: 'short' })).status).toBe(400)
	})

	it('only the invited device can decline', async () => {
		session = { ...BASE, targetDeviceId: 'guest-12345' }
		const decline = (deviceId: string) => call('PUT', undefined, { decline: true, deviceId })
		expect((await decline('someone-else-1')).status).toBe(403)
		expect(mockDb.update).not.toHaveBeenCalled()
		expect((await decline('guest-12345')).status).toBe(200)
		expect(updateChain.set).toHaveBeenCalledWith({ denied: true })
	})
})

describe('PATCH', () => {
	const approve = { requestId: requestId(OFFER), approved: true, answer: 'answer-of-alice' }

	it('only the host decides', async () => {
		session = { ...WAITING }
		for (const key of [undefined, GUEST, 'made-up']) {
			expect((await call('PATCH', key, approve)).status).toBe(403)
		}
		expect(mockDb.update).not.toHaveBeenCalled()
	})

	it('stores the answer with the approval', async () => {
		session = { ...WAITING }
		expect((await call('PATCH', HOST, approve)).status).toBe(200)
		expect(updateChain.set).toHaveBeenCalledWith({ approved: true, answer: 'answer-of-alice' })
	})

	it('denies', async () => {
		session = { ...WAITING }
		await call('PATCH', HOST, { requestId: requestId(OFFER), denied: true })
		expect(updateChain.set).toHaveBeenCalledWith({ denied: true })
	})

	it('never approves another guest than the one on screen', async () => {
		session = { ...WAITING, offer: 'offer-of-carol' }
		expect((await call('PATCH', HOST, approve)).status).toBe(409)
		expect(mockDb.update).not.toHaveBeenCalled()
	})

	it('an approval needs an answer', async () => {
		session = { ...WAITING }
		const res = await call('PATCH', HOST, { requestId: requestId(OFFER), approved: true })
		expect(res.status).toBe(400)
	})
})

describe('DELETE', () => {
	// Every request also removes expired sessions, so that is the first delete.
	it('the host ends the session, a guest only withdraws, others can do neither', async () => {
		session = { ...WAITING }
		expect((await call('DELETE')).status).toBe(403)
		expect(mockDb.delete).toHaveBeenCalledTimes(1)

		await call('DELETE', GUEST)
		expect(mockDb.delete).toHaveBeenCalledTimes(2)
		expect(updateChain.set).toHaveBeenCalledWith(expect.objectContaining({ offer: '' }))

		await call('DELETE', HOST)
		expect(mockDb.delete).toHaveBeenCalledTimes(4)
	})
})
