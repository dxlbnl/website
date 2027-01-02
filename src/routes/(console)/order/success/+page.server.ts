import { productText } from '#lib/server/products.ts';
import type { PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = ({ url }) => ({
	productName: productText(url.searchParams.get('product'))?.name ?? 'your module',
	isPreorder: url.searchParams.has('preorder')
});
