import { beforeEach, describe, expect, it, vi } from 'vitest';

const returning = vi.fn();
const onConflictDoUpdate = vi.fn<(config: { set: object; setWhere?: unknown }) => unknown>(() => ({
	returning
}));
const values = vi.fn(() => ({ onConflictDoUpdate }));
vi.mock('#lib/server/db/index.ts', () => ({ db: { insert: () => ({ values }) } }));

const { actions } = await import('./+page.server.ts');

const FIELDS = {
	productId: 'distrans-ar1',
	status: 'available',
	priceIncl: '249,95',
	priceExcl: '220',
	stripeProduct: '',
	stock: '5',
	stockBefore: '5'
};

const save = (fields: Partial<typeof FIELDS> = {}) => {
	const body = new FormData();
	for (const [name, value] of Object.entries({ ...FIELDS, ...fields })) body.set(name, value);
	const request = new Request('http://localhost/admin/products/', { method: 'POST', body });
	return actions.default({ request } as Parameters<typeof actions.default>[0]);
};

describe('/admin/products', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		returning.mockResolvedValue([{ productId: 'distrans-ar1' }]);
	});

	it('saves prices in cents', async () => {
		await save();
		expect(values).toHaveBeenCalledWith({
			productId: 'distrans-ar1',
			status: 'available',
			priceIncl: 24995,
			priceExcl: 22000,
			stripeProduct: null,
			stock: 5
		});
	});

	it('leaves a stock that was not changed alone, as an order may have lowered it', async () => {
		await save();
		expect(onConflictDoUpdate.mock.calls[0][0].set).not.toHaveProperty('stock');
	});

	it('changes the stock only when it is still what the form showed', async () => {
		await save({ stock: '', stockBefore: '5' });
		expect(onConflictDoUpdate.mock.calls[0][0].set).toHaveProperty('stock', null);
		expect(onConflictDoUpdate.mock.calls[0][0].setWhere).toBeDefined();

		returning.mockResolvedValue([]);
		expect(await save({ stock: '9' })).toMatchObject({ status: 409 });
	});

	it.each([
		{ priceIncl: '1.000' },
		{ priceIncl: '0' },
		{ priceExcl: '' },
		{ priceExcl: '-5' },
		{ stock: '1.5' },
		{ status: 'gone' },
		{ stripeProduct: 'price_123' }
	])('refuses %o', async (fields) => {
		expect(await save(fields)).toMatchObject({ status: 400 });
		expect(values).not.toHaveBeenCalled();
	});

	it('refuses a product that does not exist', async () => {
		expect(await save({ productId: 'nope' })).toMatchObject({ status: 404 });
		expect(values).not.toHaveBeenCalled();
	});
});
