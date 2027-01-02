import { cachedPage } from '#lib/server/cached-page.ts';
import { loadProducts } from '#lib/server/products.ts';
import type { ProductStatus } from '#lib/types.ts';
import type { PageServerLoad } from './$types';

export const prerender = false;
export const config = cachedPage;

const STATUS_ORDER: Record<ProductStatus, number> = {
	available: 0,
	'coming-soon': 1,
	'sold-out': 2
};

export const load: PageServerLoad = async () => {
	const products = await loadProducts();
	return { products: products.sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]) };
};
