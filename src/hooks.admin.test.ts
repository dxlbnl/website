import { describe, expect, it, vi } from 'vitest';
import { isRedirect } from '@sveltejs/kit';

vi.mock('$app/env/private', () => ({
	AUTH_SECRET: 'a-secret-for-tests-of-32-characters',
	OWNERS: 'owner@example.com'
}));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: 'https://example.com' }));
vi.mock('$app/server', () => ({ getRequestEvent: vi.fn() }));
vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));

const { handle } = await import('./hooks.server.ts');

async function request(path: string, routeId: string | null, method = 'GET') {
	const resolve = vi.fn(async () => new Response('ok'));
	const url = new URL(path, 'https://example.com');
	const event = {
		url,
		route: { id: routeId },
		request: new Request(url, { method }),
		cookies: { get: () => undefined, getAll: () => [] },
		locals: {}
	};
	const result = Promise.resolve(
		handle({ event, resolve } as unknown as Parameters<typeof handle>[0])
	);
	const response = await result.catch((thrown: unknown) => thrown);
	return { response, resolve };
}

describe('guard of the admin pages', () => {
	it.each([
		['/admin/', '/(private)/admin'],
		['/admin/orders/', '/(private)/admin/orders'],
		['/admin/mailings/one/', '/(private)/admin/mailings/[slug]'],
		['/%61dmin/orders/', '/(private)/admin/orders'],
		['/admin/not-a-page/', null]
	])('sends %s to the sign-in page without running any load', async (path, routeId) => {
		const { response, resolve } = await request(path, routeId);

		expect(isRedirect(response) && response.location).toMatch(/^\/login\?next=/);
		expect(resolve).not.toHaveBeenCalled();
	});

	it('refuses a form without running its action', async () => {
		const { response, resolve } = await request('/admin/orders/', '/(private)/admin/orders', 'POST');

		expect((response as Response).status).toBe(401);
		expect(resolve).not.toHaveBeenCalled();
	});

	it.each([
		['/login/', '/(private)/login'],
		['/notes/', '/(console)/notes']
	])('leaves %s open', async (path, routeId) => {
		const { resolve } = await request(path, routeId);

		expect(resolve).toHaveBeenCalledOnce();
	});
});
