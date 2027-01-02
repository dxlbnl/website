import { expect, it } from 'vitest';
import { withoutOrderLinks } from './vercel.svelte.ts';

it('measures every page except the order behind a link', () => {
	const page = { url: 'https://www.dexterlabs.nl/order/success/' };
	expect(withoutOrderLinks(page)).toBe(page);
	expect(withoutOrderLinks({ url: 'https://www.dexterlabs.nl/order/status/?key=a' })).toBeNull();
});
