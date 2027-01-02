import { error } from '@sveltejs/kit';
import { cachedPage } from '#lib/server/cached-page.ts';
import { loadProduct } from '#lib/server/products.ts';
import { resolveProductImage } from '#lib/utils/image.ts';
import type { PageServerLoad } from './$types';

export const prerender = false;
export const config = cachedPage;

export const load: PageServerLoad = async ({ params }) => {
	const product = await loadProduct(params.id);
	if (!product) error(404, `Product "${params.id}" not found`);

	const images = product.images?.map((path) => resolveProductImage(path, product.id));
	return { product: { ...product, images } };
};
