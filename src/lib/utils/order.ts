import type { orders } from '#lib/server/db/schema.ts';

type Order = Pick<typeof orders.$inferSelect, 'status' | 'fulfillmentStatus' | 'isPreorder'>;
type Progress = { tone: 'ok' | 'amber' | 'danger'; heading: string; text: string };

/** What the customer reads about where an order is. */
export function orderProgress(order: Order): Progress {
	if (order.fulfillmentStatus === 'cancelled') {
		return { tone: 'danger', heading: 'Cancelled.', text: 'This order is cancelled.' };
	}
	if (order.fulfillmentStatus === 'delivered') {
		return { tone: 'ok', heading: 'Delivered.', text: 'Your order has arrived. Have fun with it.' };
	}
	if (order.fulfillmentStatus === 'shipped') {
		return { tone: 'ok', heading: 'On its way.', text: 'Your order has left the lab.' };
	}
	if (order.status === 'failed') {
		return {
			tone: 'danger',
			heading: 'Payment failed.',
			text: 'The payment did not go through, so nothing will ship.'
		};
	}
	if (order.status === 'pending') {
		return {
			tone: 'amber',
			heading: 'Waiting for payment.',
			text: 'Your bank is still processing the payment. I start on your order once it is in.'
		};
	}
	return order.isPreorder
		? {
				tone: 'amber',
				heading: 'Pre-order received.',
				text: 'Your payment is in. I am working on your module and it ships when it is ready.'
			}
		: {
				tone: 'amber',
				heading: 'Getting it ready.',
				text: 'Your payment is in and I am getting your order ready to ship.'
			};
}
