import { expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';

vi.mock('$app/env/private', () => ({ ADMIN_TOKEN: 'test-token' }));

import { handle } from './hooks.server';

it.each([
	['/(console)/catalogue', 'phosphor'],
	['/(console)/order/status', 'paper']
])('renders %s with palette %s for a visitor who chose paper', async (id, palette) => {
	const event = { route: { id }, cookies: { get: () => 'paper' } } as unknown as RequestEvent;
	const resolve = async (
		_: RequestEvent,
		options: { transformPageChunk: (chunk: { html: string }) => string }
	) => new Response(options.transformPageChunk({ html: '<html>' }));

	const response = await handle({ event, resolve } as unknown as Parameters<typeof handle>[0]);
	expect(await response.text()).toContain(`data-palette="${palette}"`);
});
