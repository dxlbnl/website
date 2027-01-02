import { describe, expect, it } from 'vitest';
import { orderProgress } from './order.ts';

const order = { status: 'paid', fulfillmentStatus: 'unfulfilled', isPreorder: false } as const;

describe('orderProgress', () => {
	it.each([
		[order, 'Getting it ready.'],
		[{ ...order, isPreorder: true }, 'Pre-order received.'],
		[{ ...order, status: 'pending' }, 'Waiting for payment.'],
		[{ ...order, status: 'failed' }, 'Payment failed.'],
		[{ ...order, fulfillmentStatus: 'shipped' }, 'On its way.'],
		[{ ...order, fulfillmentStatus: 'delivered' }, 'Delivered.'],
		[{ ...order, status: 'failed', fulfillmentStatus: 'cancelled' }, 'Cancelled.']
	] as const)('tells where %j is', (given, heading) => {
		expect(orderProgress(given).heading).toBe(heading);
	});
});
