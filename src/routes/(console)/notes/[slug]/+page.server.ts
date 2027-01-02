import { loadProduct } from '#lib/server/products.ts';
import type { NoteFrontmatter } from '#lib/types.ts';
import type { PageServerLoad } from './$types';

const notes = import.meta.glob<NoteFrontmatter>('/content/notes/*/index.md', {
	eager: true,
	import: 'metadata'
});

export const load: PageServerLoad = async ({ params }) => {
	const productId = notes[`/content/notes/${params.slug}/index.md`]?.productId;
	return { product: productId ? await loadProduct(productId) : undefined };
};
