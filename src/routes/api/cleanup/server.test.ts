import { beforeEach, describe, expect, it, vi } from 'vitest'
import { drizzle } from 'drizzle-orm/pg-proxy'

const queries: string[] = []
const db = drizzle(async (query) => {
	queries.push(query)
	return { rows: [] }
})
const rateLimit = vi.fn(async () => ({ blocked: false }))

vi.mock('#lib/server/db/index.ts', () => ({ db }))
vi.mock('#lib/server/ratelimit.ts', () => ({
	rateLimit,
	rateLimitedResponse: () => new Response(null, { status: 429 })
}))

async function callGET() {
	const { GET } = await import('./+server.js')
	return GET({ request: new Request('http://localhost/api/cleanup') } as Parameters<typeof GET>[0])
}

describe('/api/cleanup', () => {
	beforeEach(() => {
		queries.length = 0
	})

	it('deletes only visits and opens older than 2 years, and empties stored addresses', async () => {
		expect((await callGET()).status).toBe(200)
		expect(queries).toEqual([
			`delete from "pageviews" where "pageviews"."visited_at" < now() - interval '2 years'`,
			`delete from "email_opens" where "email_opens"."opened_at" < now() - interval '2 years'`,
			`update "email_opens" set "recipient_email" = $1 where "email_opens"."recipient_email" is not null`
		])
	})

	it('touches nothing when rate limited', async () => {
		rateLimit.mockResolvedValueOnce({ blocked: true })
		expect((await callGET()).status).toBe(429)
		expect(queries).toEqual([])
	})
})
