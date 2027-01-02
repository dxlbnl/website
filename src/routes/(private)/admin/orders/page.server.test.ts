import { beforeEach, describe, expect, it, vi } from 'vitest';

const returning = vi.fn();
const set = vi.fn(() => ({ where: () => ({ returning }) }));
vi.mock('#lib/server/db/index.ts', () => ({ db: { update: () => ({ set }) } }));

const { actions } = await import('./+page.server.ts');

const save = (fields: Record<string, string>) => {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	const request = new Request('http://localhost/admin/orders/', { method: 'POST', body });
	return actions.fulfillment({ request } as Parameters<typeof actions.fulfillment>[0]);
};

describe('/admin/orders fulfillment', () => {
	beforeEach(() => {
		set.mockClear();
		returning.mockReset().mockResolvedValue([{ id: 7 }]);
	});

	it('saves the new status', async () => {
		await save({ id: '7', fulfillmentStatus: 'shipped' });
		expect(set).toHaveBeenCalledWith({ fulfillmentStatus: 'shipped' });
	});

	it('refuses an unknown status or order', async () => {
		expect(await save({ id: '7', fulfillmentStatus: 'lost' })).toMatchObject({ status: 400 });
		expect(await save({ id: 'x', fulfillmentStatus: 'shipped' })).toMatchObject({ status: 400 });
		expect(set).not.toHaveBeenCalled();

		returning.mockResolvedValue([]);
		expect(await save({ id: '8', fulfillmentStatus: 'shipped' })).toMatchObject({ status: 404 });
	});
});
