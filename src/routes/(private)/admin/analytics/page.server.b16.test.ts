import type { ResolveOptions } from '@sveltejs/kit/hooks';

/**
 * B16: Guard against missing VISITOR_HASH_SALT in production — hook tests
 *
 * Acceptance criteria:
 *
 * AC1  console.error is called when VISITOR_HASH_SALT === 'dxlb-default-salt' —
 *      REMOVED: this behaviour now lives in src/middleware.ts (B32) and is
 *      covered by B32 AC17/18 tests in src/middleware.test.ts.
 * AC2  The pageview insert still executes when the salt is the insecure default —
 *      REMOVED: tracking now happens in src/middleware.ts (B32).
 * AC3  console.error is NOT called when VISITOR_HASH_SALT is a non-default value.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

// ---------------------------------------------------------------------------
// Static mocks — hoisted by Vitest before any import resolution.
// ---------------------------------------------------------------------------

vi.mock('#lib/server/db/index.ts', () => {
	const insertValues = vi.fn();
	const insertExecute = vi.fn(() => Promise.resolve());
	const insertChain = { values: insertValues };

	insertValues.mockReturnValue({ execute: insertExecute });

	return { db: { insert: vi.fn(() => insertChain) } };
});

vi.mock('$app/env', () => ({ building: false }));

// Signing in needs settings of its own, and no session is involved here
vi.mock('#lib/server/sign-in.ts', () => ({
	signIn: {
		protect: ({ event, resolve }: { event: unknown; resolve: (event: unknown) => unknown }) =>
			resolve(event)
	}
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a minimal SvelteKit-like event object whose request looks like an
 * HTML page response origin.
 */
function makeEvent(pathname = '/notes/001-test') {
	return {
		cookies: {
			get: vi.fn(() => undefined),
			set: vi.fn(),
		},
		request: new Request(`http://localhost${pathname}`, {
			headers: { 'user-agent': 'TestBrowser/1.0' },
		}),
		url: new URL(`http://localhost${pathname}`),
		getClientAddress: () => '127.0.0.1',
	}
}

/**
 * Build a resolve function that returns an HTML response.
 */
function makeResolve() {
	return vi.fn(async (_event: unknown, opts?: ResolveOptions) => {
		const html = await opts?.transformPageChunk?.({ html: '<html lang="en"></html>', done: true }) ?? '<html></html>';

		return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
	});
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('B16 — VISITOR_HASH_SALT guard in handle hook', () => {
	afterEach(() => {
		vi.resetModules()
	})

	// AC3: the hook itself must NOT emit a console.error for a valid salt
	// (the error for the insecure default is now emitted by middleware.ts)

	it('AC3: does NOT call console.error when VISITOR_HASH_SALT is a non-default value', async () => {
		vi.doMock('$app/env/private', () => ({
			VISITOR_HASH_SALT: 'my-real-secret-salt',
		}))

		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		const { handle } = await import('../../../../hooks.server.js');

		await handle({ event: makeEvent() as never, resolve: makeResolve() });
		expect(errorSpy).not.toHaveBeenCalled();
		errorSpy.mockRestore();
	});
});
