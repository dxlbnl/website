import { expect, it } from 'vitest';
import { withoutPrivateLinks } from './vercel.svelte.ts';

it('measures every page except those with a key in their address', () => {
	const page = { url: 'https://www.dexterlabs.nl/order/success/' };
	expect(withoutPrivateLinks(page)).toBe(page);
	expect(withoutPrivateLinks({ url: 'https://www.dexterlabs.nl/order/status/?key=a' })).toBeNull();
	expect(
		withoutPrivateLinks({ url: 'https://www.dexterlabs.nl/login/confirm/?token=a' })
	).toBeNull();
});
