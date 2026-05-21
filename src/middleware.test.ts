/**
 * B32: Move pageview tracking to Vercel edge middleware — failing tests (red step)
 *
 * Acceptance criteria tested here (from wiki/specs/B32-pageview-tracking-edge-middleware.md):
 *
 * AC2/3   src/middleware.ts exists and exports a default function
 * AC4     src/middleware.ts exports a `config` object with a `matcher` array
 * AC5–10  shouldTrack(url): HTML page paths tracked; /api/, /_app/, /_vercel/,
 *         /.well-known/, and static asset extensions are NOT tracked
 * AC11    Tracked request without existing sid → response carries Set-Cookie: sid=…
 * AC12    Tracked request with existing sid → no Set-Cookie for sid emitted
 * AC17/18 Salt guard: console.error when process.env.VISITOR_HASH_SALT is the insecure default
 * AC23    Referrer normalisation: strips query string + fragment; null for missing/invalid
 * AC27    Hooks cleanup regression: hooks.server.ts must NOT contain pageviews or
 *         computeVisitorHash (currently FAILS because the tracking block is still present)
 */

import { readFileSync } from 'fs'
import { resolve } from 'path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ---------------------------------------------------------------------------
// Helper: resolve project-relative paths reliably
// ---------------------------------------------------------------------------

const projectRoot = resolve(import.meta.dirname, '..')

// ---------------------------------------------------------------------------
// AC27: Hooks cleanup regression guard
//
// This test reads the raw source of hooks.server.ts and asserts that the
// tracking block has been removed. It will FAIL today because the file still
// contains the tracking code. The implementer's job is to clean hooks.server.ts,
// at which point this test will pass.
// ---------------------------------------------------------------------------

describe('B32 AC27 — hooks.server.ts cleanup regression', () => {
	it('hooks.server.ts does not import or reference pageviews', () => {
		const src = readFileSync(resolve(projectRoot, 'src/hooks.server.ts'), 'utf-8')
		expect(src).not.toContain('pageviews')
	})

	it('hooks.server.ts does not import or reference computeVisitorHash', () => {
		const src = readFileSync(resolve(projectRoot, 'src/hooks.server.ts'), 'utf-8')
		expect(src).not.toContain('computeVisitorHash')
	})

	it('hooks.server.ts does not import $lib/server/db', () => {
		const src = readFileSync(resolve(projectRoot, 'src/hooks.server.ts'), 'utf-8')
		expect(src).not.toContain("'$lib/server/db'")
	})

	it('hooks.server.ts does not import $app/environment (building guard removed)', () => {
		const src = readFileSync(resolve(projectRoot, 'src/hooks.server.ts'), 'utf-8')
		expect(src).not.toContain("'$app/environment'")
	})

	it('hooks.server.ts does not import VISITOR_HASH_SALT from $env/static/private', () => {
		const src = readFileSync(resolve(projectRoot, 'src/hooks.server.ts'), 'utf-8')
		expect(src).not.toContain('VISITOR_HASH_SALT')
	})
})

// ---------------------------------------------------------------------------
// AC2/3/4: Middleware file exists and has correct export shape
//
// We cannot import the middleware directly in this test environment because it
// would attempt to connect to the Neon DB. We verify the shape by reading the
// source and checking for the required export signatures.
// ---------------------------------------------------------------------------

describe('B32 AC2/3/4 — middleware file and export shape', () => {
	it('src/middleware.ts exists', () => {
		let src: string
		try {
			src = readFileSync(resolve(projectRoot, 'src/middleware.ts'), 'utf-8')
		} catch {
			src = ''
		}
		expect(src).not.toBe('')
	})

	it('src/middleware.ts has a default function export', () => {
		let src: string
		try {
			src = readFileSync(resolve(projectRoot, 'src/middleware.ts'), 'utf-8')
		} catch {
			src = ''
		}
		// Accepts: "export default function middleware" or "export default async function middleware"
		expect(src).toMatch(/export default (async )?function\s+\w*\s*\(/)
	})

	it('src/middleware.ts exports a config object with a matcher array', () => {
		let src: string
		try {
			src = readFileSync(resolve(projectRoot, 'src/middleware.ts'), 'utf-8')
		} catch {
			src = ''
		}
		expect(src).toContain('export const config')
		expect(src).toContain('matcher')
	})
})

// ---------------------------------------------------------------------------
// AC5–10: Request filtering — shouldTrack(pathname)
//
// The middleware must expose (or inline) logic to decide whether a path should
// be tracked. We test this as a pure function extracted from the middleware
// module. Since the middleware module does not yet exist, these tests fail with
// a module-not-found error — which is the correct red failure.
//
// The function signature expected:
//   export function shouldTrack(pathname: string): boolean
// ---------------------------------------------------------------------------

describe('B32 AC5–10 — shouldTrack: request filtering', () => {
	// Lazy import so missing-module failures are scoped to the test, not setup.
	async function getShouldTrack(): Promise<(pathname: string) => boolean> {
		const mod = await import('./middleware.js')
		return (mod as unknown as { shouldTrack: (p: string) => boolean }).shouldTrack
	}

	it('AC6: /notes/003-conduit-pdx1/ is tracked (HTML page path)', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/notes/003-conduit-pdx1/')).toBe(true)
	})

	it('AC6: / (homepage) is tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/')).toBe(true)
	})

	it('AC6: /catalogue/pdx1 is tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/catalogue/pdx1')).toBe(true)
	})

	it('AC8: /api/og?title=Hello is NOT tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/api/og')).toBe(false)
	})

	it('AC8: /api/ prefix is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/api/checkout')).toBe(false)
	})

	it('AC7: /_app/immutable/entry/start.js is NOT tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/_app/immutable/entry/start.CUzNEGgZ.js')).toBe(false)
	})

	it('AC5: /_vercel/ paths are not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/_vercel/insights/script.js')).toBe(false)
	})

	it('AC5: /.well-known/ paths are not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/.well-known/security.txt')).toBe(false)
	})

	it('AC9: /favicon.ico is NOT tracked (.ico extension)', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/favicon.ico')).toBe(false)
	})

	it('AC10: /sitemap.xml is NOT tracked (.xml extension)', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/sitemap.xml')).toBe(false)
	})

	it('AC5: .js extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/some/file.js')).toBe(false)
	})

	it('AC5: .css extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/some/styles.css')).toBe(false)
	})

	it('AC5: .svg extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/images/logo.svg')).toBe(false)
	})

	it('AC5: .png extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/images/hero.png')).toBe(false)
	})

	it('AC5: .webp extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/images/photo.webp')).toBe(false)
	})

	it('AC5: .woff2 extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/fonts/mono.woff2')).toBe(false)
	})

	it('AC5: .woff extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/fonts/mono.woff')).toBe(false)
	})

	it('AC5: .json extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/manifest.json')).toBe(false)
	})

	it('AC5: .txt extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/robots.txt')).toBe(false)
	})

	it('AC5: .map extension is not tracked', async () => {
		const shouldTrack = await getShouldTrack()
		expect(shouldTrack('/app.js.map')).toBe(false)
	})
})

// ---------------------------------------------------------------------------
// AC23: Referrer normalisation
//
// normaliseReferrer(rawReferer: string | null): string | null
//   - null input → null
//   - invalid URL → null
//   - valid URL → origin + pathname only (no query, no fragment)
// ---------------------------------------------------------------------------

describe('B32 AC23 — referrer normalisation', () => {
	async function getNormaliseReferrer(): Promise<(r: string | null) => string | null> {
		const mod = await import('./middleware.js')
		return (mod as unknown as { normaliseReferrer: (r: string | null) => string | null })
			.normaliseReferrer
	}

	it('null referrer → null', async () => {
		const normalise = await getNormaliseReferrer()
		expect(normalise(null)).toBeNull()
	})

	it('invalid URL string → null', async () => {
		const normalise = await getNormaliseReferrer()
		expect(normalise('not a url')).toBeNull()
	})

	it('valid URL with query string → origin + pathname only', async () => {
		const normalise = await getNormaliseReferrer()
		expect(normalise('https://example.com/page?q=secret&utm=blah')).toBe(
			'https://example.com/page',
		)
	})

	it('valid URL with fragment → origin + pathname only', async () => {
		const normalise = await getNormaliseReferrer()
		expect(normalise('https://example.com/post#section')).toBe('https://example.com/post')
	})

	it('valid URL with both query and fragment → origin + pathname only', async () => {
		const normalise = await getNormaliseReferrer()
		expect(normalise('https://example.com/path?x=1#y')).toBe('https://example.com/path')
	})

	it('valid URL with no query or fragment → origin + pathname returned as-is', async () => {
		const normalise = await getNormaliseReferrer()
		expect(normalise('https://reddit.com/r/synthdiy/')).toBe('https://reddit.com/r/synthdiy/')
	})

	it('URL with non-standard port is preserved in origin', async () => {
		const normalise = await getNormaliseReferrer()
		expect(normalise('http://localhost:5173/notes?draft=1')).toBe('http://localhost:5173/notes')
	})
})

// ---------------------------------------------------------------------------
// AC17/18: Salt guard — middleware emits console.error for the insecure default
//
// We test the extractable logic that checks the salt value. The middleware
// must export a testable `checkSaltGuard(salt: string): void` function, or the
// guard logic must be triggered by calling the middleware with a mocked
// DB/env setup. We test the exported helper directly.
// ---------------------------------------------------------------------------

describe('B32 AC17/18 — salt guard: console.error on insecure default', () => {
	let errorSpy: ReturnType<typeof vi.spyOn>

	beforeEach(() => {
		errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
	})

	afterEach(() => {
		errorSpy.mockRestore()
	})

	async function getCheckSaltGuard(): Promise<(salt: string) => void> {
		const mod = await import('./middleware.js')
		return (mod as unknown as { checkSaltGuard: (salt: string) => void }).checkSaltGuard
	}

	it('AC18: console.error is called when salt is "dxlb-default-salt"', async () => {
		const checkSaltGuard = await getCheckSaltGuard()
		checkSaltGuard('dxlb-default-salt')
		expect(errorSpy).toHaveBeenCalled()
		const msg = errorSpy.mock.calls[0][0] as string
		expect(msg).toContain('VISITOR_HASH_SALT')
	})

	it('AC18: the error message warns that hashes are predictable', async () => {
		const checkSaltGuard = await getCheckSaltGuard()
		checkSaltGuard('dxlb-default-salt')
		const msg = errorSpy.mock.calls[0][0] as string
		expect(msg).toMatch(/predictable|insecure/i)
	})

	it('AC17: console.error is NOT called for a non-default salt', async () => {
		const checkSaltGuard = await getCheckSaltGuard()
		checkSaltGuard('my-real-production-secret')
		expect(errorSpy).not.toHaveBeenCalled()
	})
})

// ---------------------------------------------------------------------------
// AC11/12: Session cookie (sid) handling
//
// getSid(cookieHeader: string | null): { sid: string; isNew: boolean }
//   - No cookie header → new UUID generated, isNew=true
//   - Cookie header without sid → new UUID generated, isNew=true
//   - Cookie header with sid=<value> → existing value reused, isNew=false
// ---------------------------------------------------------------------------

describe('B32 AC11/12 — session cookie extraction', () => {
	async function getGetSid(): Promise<
		(cookieHeader: string | null) => { sid: string; isNew: boolean }
	> {
		const mod = await import('./middleware.js')
		return (
			mod as unknown as {
				getSid: (c: string | null) => { sid: string; isNew: boolean }
			}
		).getSid
	}

	it('AC11: null cookie header → generates a new UUID sid', async () => {
		const getSid = await getGetSid()
		const result = getSid(null)
		expect(result.isNew).toBe(true)
		// UUID v4 pattern
		expect(result.sid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
	})

	it('AC11: cookie header with no sid → generates a new UUID sid', async () => {
		const getSid = await getGetSid()
		const result = getSid('dxlb-palette=phosphor; other=value')
		expect(result.isNew).toBe(true)
		expect(result.sid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i)
	})

	it('AC12: cookie header with existing sid → reuses the existing value', async () => {
		const getSid = await getGetSid()
		const existingId = '550e8400-e29b-41d4-a716-446655440000'
		const result = getSid(`sid=${existingId}; dxlb-palette=phosphor`)
		expect(result.isNew).toBe(false)
		expect(result.sid).toBe(existingId)
	})

	it('AC12: isNew=false means no Set-Cookie header should be emitted', async () => {
		const getSid = await getGetSid()
		const existingId = '12345678-1234-4321-abcd-123456789abc'
		const result = getSid(`sid=${existingId}`)
		expect(result.isNew).toBe(false)
	})

	it('AC11: two calls without a sid generate different UUIDs', async () => {
		const getSid = await getGetSid()
		const r1 = getSid(null)
		const r2 = getSid(null)
		expect(r1.sid).not.toBe(r2.sid)
	})
})

// ---------------------------------------------------------------------------
// AC30/AC31: Response pass-through — middleware must forward real responses
//
// Non-tracked paths: middleware calls fetch(request) and returns the real upstream response.
// Tracked paths: middleware calls fetch(request), appends Set-Cookie for new sid, returns response.
//
// fetch is mocked via vi.stubGlobal so no real network call is made.
// The module import is cached within the test run; the stub intercepts the global
// fetch reference that the middleware function calls at runtime.
// ---------------------------------------------------------------------------

describe('B32 AC30/AC31 — response pass-through via fetch(request)', () => {
	beforeEach(() => {
		vi.stubGlobal('fetch', vi.fn())
	})

	afterEach(() => {
		vi.unstubAllGlobals()
	})

	async function getMiddleware(): Promise<(req: Request) => Promise<Response>> {
		const mod = await import('./middleware.js')
		return (mod as unknown as { default: (req: Request) => Promise<Response> }).default
	}

	it('AC30: non-tracked path — fetch(request) is called and its response is returned', async () => {
		const fakeResponse = new Response('<html>ok</html>', { status: 200 })
		vi.mocked(fetch).mockResolvedValue(fakeResponse)

		const middleware = await getMiddleware()
		const req = new Request('https://example.com/_app/immutable/index.js')
		const res = await middleware(req)

		expect(fetch).toHaveBeenCalledWith(req)
		expect(res).toBe(fakeResponse)
	})

	it('AC31: tracked path without sid — fetch(request) called and Set-Cookie: sid= appended', async () => {
		const fakeResponse = new Response('<html>page</html>', {
			status: 200,
			headers: { 'content-type': 'text/html' },
		})
		vi.mocked(fetch).mockResolvedValue(fakeResponse)

		const middleware = await getMiddleware()
		const req = new Request('https://example.com/notes/some-slug/', {
			headers: { 'x-forwarded-for': '1.2.3.4' },
		})
		const res = await middleware(req)

		expect(fetch).toHaveBeenCalledWith(req)
		const setCookie = res.headers.get('Set-Cookie')
		expect(setCookie).not.toBeNull()
		expect(setCookie).toMatch(/sid=/)
	})

	it('AC31: tracked path with existing sid — no new Set-Cookie emitted', async () => {
		const fakeResponse = new Response('<html>page</html>', { status: 200 })
		vi.mocked(fetch).mockResolvedValue(fakeResponse)

		const middleware = await getMiddleware()
		const existingId = '550e8400-e29b-41d4-a716-446655440000'
		const req = new Request('https://example.com/notes/some-slug/', {
			headers: {
				cookie: `sid=${existingId}`,
				'x-forwarded-for': '1.2.3.4',
			},
		})
		const res = await middleware(req)

		expect(fetch).toHaveBeenCalledWith(req)
		const setCookie = res.headers.get('Set-Cookie')
		expect(setCookie).toBeNull()
	})
})
