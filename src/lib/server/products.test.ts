import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.fn();
vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		select: () => ({
			from: () => ({ where: rows, then: (done: (found: unknown) => void) => done(rows()) })
		})
	}
}));

const { loadProduct, loadProducts } = await import('./products.ts');

const SHOP = {
	productId: 'distrans-ar1',
	status: 'available',
	priceIncl: 25000,
	priceExcl: 22000,
	stripeProduct: 'prod_1',
	stock: null as number | null,
	updatedAt: new Date()
};

describe('products', () => {
	beforeEach(() => rows.mockReset());

	it('joins the text and the shop, and keeps the stock itself private', async () => {
		rows.mockReturnValue([{ ...SHOP, stock: 3 }]);
		const product = await loadProduct('distrans-ar1');
		expect(product).toMatchObject({ name: 'Distrans AR-1', priceIncl: 25000, status: 'available' });
		expect(product).not.toHaveProperty('stock');
	});

	it.each([
		[null, 'available'],
		[1, 'available'],
		[0, 'sold-out'],
		[-1, 'sold-out']
	])('with stock %s it is %s', async (stock, status) => {
		rows.mockReturnValue([{ ...SHOP, stock }]);
		expect(await loadProduct('distrans-ar1')).toMatchObject({ status });
	});

	it('leaves out a product without a price', async () => {
		rows.mockReturnValue([SHOP]);
		expect((await loadProducts()).map((product) => product.id)).toEqual(['distrans-ar1']);

		rows.mockReturnValue([]);
		expect(await loadProduct('distrans-ar1')).toBeUndefined();
	});

	it('does not ask the database for a product that has no text', async () => {
		expect(await loadProduct('nope')).toBeUndefined();
		expect(rows).not.toHaveBeenCalled();
	});
});
