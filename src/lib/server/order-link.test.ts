import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ STRIPE_WEBHOOK_SECRET: 'whsec_test' }));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: 'https://example.com' }));

const { createOrderLink, readOrderKey } = await import('./order-link.ts');

const DAY = 24 * 60 * 60 * 1000;
const keyOf = (link: string) => new URL(link).searchParams.get('key')!;

describe('order link', () => {
	it('opens the order it was made for, next to the link of another order', () => {
		const first = createOrderLink('cs_test_1');
		const second = createOrderLink('cs_test_2');

		expect(first).toMatch(/^https:\/\/example\.com\/order\/status\/\?key=/);
		expect(readOrderKey(keyOf(first))).toBe('cs_test_1');
		expect(readOrderKey(keyOf(second))).toBe('cs_test_2');
	});

	it('stops working after a year', () => {
		const key = keyOf(createOrderLink('cs_test_1', 0));

		expect(readOrderKey(key, 364 * DAY)).toBe('cs_test_1');
		expect(readOrderKey(key, 365 * DAY)).toBeUndefined();
	});

	it('refuses a key that was changed', () => {
		const [id, expires, signature] = keyOf(createOrderLink('cs_test_1')).split('.');

		expect(readOrderKey(`cs_test_2.${expires}.${signature}`)).toBeUndefined();
		expect(readOrderKey(`${id}.zzzzzzzzzz.${signature}`)).toBeUndefined();
		expect(readOrderKey(`${id}.${expires}.${signature.slice(1)}`)).toBeUndefined();
		expect(readOrderKey(`${id}.${expires}`)).toBeUndefined();
		expect(readOrderKey(`${id}.${expires}.${signature}.x`)).toBeUndefined();
		expect(readOrderKey('')).toBeUndefined();
		expect(readOrderKey(null)).toBeUndefined();
	});
});
