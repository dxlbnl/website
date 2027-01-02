import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { orders } from '#lib/server/db/schema.ts';
import { readOrderKey } from '#lib/server/order-link.ts';
import { loadProduct } from '#lib/server/products.ts';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async ({ url, setHeaders }) => {
	setHeaders({ 'cache-control': 'private, no-store' });

	const stripeSessionId = readOrderKey(url.searchParams.get('key'));
	if (!stripeSessionId) error(404, 'This order link is wrong or has expired');

	const [order] = await db
		.select({
			id: orders.id,
			productId: orders.productId,
			amountTotal: orders.amountTotal,
			currency: orders.currency,
			status: orders.status,
			fulfillmentStatus: orders.fulfillmentStatus,
			isPreorder: orders.isPreorder,
			shippingName: orders.shippingName,
			shippingAddress: orders.shippingAddress,
			createdAt: orders.createdAt
		})
		.from(orders)
		.where(eq(orders.stripeSessionId, stripeSessionId))
		.limit(1);
	if (!order) error(404, 'This order is not found');

	const product = await loadProduct(order.productId);

	return { order, productName: product?.name ?? order.productId };
};
