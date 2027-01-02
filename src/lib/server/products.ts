import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { shopProducts } from '#lib/server/db/schema.ts';
import type { Product, ProductFrontmatter } from '#lib/types.ts';

type ShopProduct = typeof shopProducts.$inferSelect;

/** The text of every product, also of one that has no price yet. */
export const productTexts = Object.values(
	import.meta.glob<ProductFrontmatter>('/content/products/*.md', {
		eager: true,
		import: 'metadata'
	})
);

export function productText(id: string | null): ProductFrontmatter | undefined {
	return productTexts.find((text) => text.id === id);
}

function toProduct(text: ProductFrontmatter, shop: ShopProduct): Product {
	const soldOut = shop.stock !== null && shop.stock <= 0;
	return {
		...text,
		status: soldOut ? 'sold-out' : shop.status,
		stripeProduct: shop.stripeProduct,
		priceIncl: shop.priceIncl,
		priceExcl: shop.priceExcl
	};
}

/** The products with a price, so not one that is only a text yet. */
export async function loadProducts(): Promise<Product[]> {
	const rows = new Map((await db.select().from(shopProducts)).map((row) => [row.productId, row]));
	return productTexts.flatMap((text) => {
		const shop = rows.get(text.id);
		return shop ? [toProduct(text, shop)] : [];
	});
}

export async function loadProduct(id: string): Promise<Product | undefined> {
	const text = productText(id);
	if (!text) return;
	const [shop] = await db.select().from(shopProducts).where(eq(shopProducts.productId, id));
	return shop && toProduct(text, shop);
}
