import type { ProductFrontmatter } from '#lib/types.ts';

type ProductModule = { metadata: ProductFrontmatter };

const productModules = import.meta.glob<ProductModule>('/content/products/*.md');

export async function loadProduct(productSlug: string): Promise<ProductFrontmatter | undefined> {
	const productModule = productModules[`/content/products/${productSlug}.md`];
	if (productModule) {
		return (await productModule()).metadata;
	}
}
