import { fail } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '#lib/server/db/index.ts';
import { productStatusEnum, shopProducts } from '#lib/server/db/schema.ts';
import { productText, productTexts } from '#lib/server/products.ts';
import type { Actions, PageServerLoad } from './$types';

export const prerender = false;

export const load: PageServerLoad = async () => {
	const rows = new Map((await db.select().from(shopProducts)).map((row) => [row.productId, row]));
	return { products: productTexts.map(({ id, name }) => ({ id, name, shop: rows.get(id) })) };
};

const euros = (label: string) =>
	z
		.string()
		.trim()
		.regex(/^\d{1,5}([.,]\d{1,2})?$/, `${label}: write an amount such as 199,95`)
		.transform((text) => Math.round(Number(text.replace(',', '.')) * 100))
		.refine((cents) => cents > 0, `${label}: has to be more than zero`);

const stock = z
	.string()
	.trim()
	.regex(/^(-?\d{1,6})?$/, 'Stock: write a whole number, or leave it empty')
	.transform((text) => (text === '' ? null : Number(text)));

const formSchema = z.object({
	status: z.enum(productStatusEnum.enumValues, 'Choose a status'),
	priceIncl: euros('Price in the EU'),
	priceExcl: euros('Price outside the EU'),
	stripeProduct: z
		.string()
		.trim()
		.regex(/^(prod_\w+)?$/, 'Stripe product: this starts with prod_')
		.transform((text) => text || null),
	stock,
	stockBefore: stock
});

export const actions = {
	default: async ({ request }) => {
		const form = Object.fromEntries(await request.formData());
		const productId = String(form.productId);
		if (!productText(productId)) return fail(404, { productId, message: 'Unknown product' });

		const parsed = formSchema.safeParse(form);
		if (!parsed.success) {
			return fail(400, { productId, message: parsed.error.issues[0].message });
		}

		const { stock, stockBefore, ...values } = parsed.data;
		const changes = { ...values, updatedAt: new Date() };
		// An order can lower the stock while this form is open. So leave a stock that was not changed
		// here alone, and refuse a change to a number that is no longer right.
		const saved = await db
			.insert(shopProducts)
			.values({ productId, stock, ...values })
			.onConflictDoUpdate(
				stock === stockBefore
					? { target: shopProducts.productId, set: changes }
					: {
							target: shopProducts.productId,
							set: { ...changes, stock },
							setWhere: sql`${shopProducts.stock} is not distinct from ${stockBefore}::integer`
						}
			)
			.returning({ productId: shopProducts.productId });
		if (saved.length === 0) {
			return fail(409, {
				productId,
				message: 'The stock changed in the meantime. Reload the page and try again.'
			});
		}
		return { productId, message: 'Saved. The shop shows it within a few minutes.' };
	}
} satisfies Actions;
