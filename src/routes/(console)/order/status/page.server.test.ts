import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({ STRIPE_WEBHOOK_SECRET: 'whsec_test' }));
vi.mock('$app/env/public', () => ({ PUBLIC_SITE_URL: 'https://example.com' }));

const limit = vi.fn();
const where = vi.fn(() => ({ limit }));
vi.mock('#lib/server/db/index.ts', () => ({
	db: { select: () => ({ from: () => ({ where }) }) }
}));

const { load } = await import('./+page.server.ts');
const { createOrderLink } = await import('#lib/server/order-link.ts');

const open = (link: string) => {
	const setHeaders = vi.fn();
	const result = load({ url: new URL(link), setHeaders } as unknown as Parameters<typeof load>[0]);
	return { result, setHeaders };
};

describe('/order/status', () => {
	beforeEach(() => {
		limit.mockReset();
		where.mockClear();
	});

	it('shows the order of the link and keeps it out of caches', async () => {
		limit.mockResolvedValue([{ id: 7, productId: 'distrans-ar1' }]);
		const { result, setHeaders } = open(createOrderLink('cs_test_1'));

		expect(await result).toMatchObject({ order: { id: 7 }, productName: expect.any(String) });
		expect(setHeaders).toHaveBeenCalledWith({ 'cache-control': 'private, no-store' });
	});

	it('does not look for an order without a right key', async () => {
		await expect(open('https://example.com/order/status/').result).rejects.toMatchObject({
			status: 404
		});
		await expect(
			open('https://example.com/order/status/?key=cs_test_1.zzzzzzzzz.nope').result
		).rejects.toMatchObject({ status: 404 });
		expect(where).not.toHaveBeenCalled();
	});

	it('gives 404 when the order does not exist', async () => {
		limit.mockResolvedValue([]);
		await expect(open(createOrderLink('cs_gone')).result).rejects.toMatchObject({ status: 404 });
	});
});
