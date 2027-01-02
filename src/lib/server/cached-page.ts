import type { Config } from '@sveltejs/adapter-vercel';

/**
 * For a public page that shows prices or stock. Vercel keeps one copy for all visitors and makes a
 * new one at most once a minute. So nothing on such a page may depend on who is asking.
 */
export const cachedPage = { isr: { expiration: 60 } } satisfies Config;

/** The routes that export `cachedPage` as their `config`. */
export const CACHED_ROUTES = new Set<string | null>([
	'/(console)',
	'/(console)/catalogue',
	'/(console)/catalogue/[id]'
]);
