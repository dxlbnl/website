import { expect, it } from 'vitest';
import { renderOrderEmail } from './render.ts';

it('puts the link to the order in the confirmation email', () => {
	const orderLink = 'https://example.com/order/status/?key=a.b.c';
	const html = renderOrderEmail({
		productId: 'distrans-ar1',
		amountTotal: 12695,
		currency: 'eur',
		isPreorder: false,
		orderLink
	});
	expect(html).toContain(`href="${orderLink}"`);
});
