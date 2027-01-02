/** /api/share: starting a session */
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

const insertChain = makeChain()
const mockDb = { insert: vi.fn(() => insertChain), delete: vi.fn(() => makeChain()) }

vi.mock('#lib/server/db/index.ts', () => ({ db: mockDb }))
vi.mock('#lib/server/ratelimit.ts', () => ({ rateLimit: async () => ({ blocked: false }) }))
vi.mock('$app/env/private', () => ({ STRIPE_WEBHOOK_SECRET: 'whsec_test' }))
vi.mock('nanoid', () => ({ nanoid: () => 'test1234' }))

const { POST } = await import('./+server.js')
const { hostKey } = await import('#lib/server/share-key.ts')

const post = (body: unknown) =>
	POST({
		request: new Request('http://localhost/api/share', { method: 'POST', body: JSON.stringify(body) }),
	} as Parameters<typeof POST>[0])

describe('/api/share POST', () => {
	beforeEach(() => vi.clearAllMocks())

	it('starts an empty session and gives the host its key', async () => {
		const res = await post({ hostName: 'Alice', hostDeviceId: 'device-abc-12345' })
		expect(await res.json()).toEqual({ id: 'test1234', key: hostKey('test1234') })
		expect(insertChain.values).toHaveBeenCalledWith(
			expect.objectContaining({ id: 'test1234', offer: '', hostName: 'Alice' })
		)
	})

	it('removes expired sessions', async () => {
		await post({})
		expect(mockDb.delete).toHaveBeenCalledOnce()
	})

	it.each([{ hostName: 'a'.repeat(65) }, { targetDeviceId: 'short' }, { hostDeviceId: 'x'.repeat(37) }])(
		'refuses invalid input %#',
		async (body) => {
			await expect(post(body)).rejects.toMatchObject({ status: 400 })
			expect(mockDb.insert).not.toHaveBeenCalled()
		}
	)
})
