<script lang="ts">
	import { Button, PageHero } from '@dxlbnl/ui';
	import { enhance } from '$app/forms';
	import { fmtDateTime } from '#lib/utils/fmt.ts';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const euros = (cents: number | undefined) =>
		cents === undefined ? '' : (cents / 100).toFixed(2).replace('.', ',');
</script>

<PageHero
	eyebrow="// ADMIN · PRODUCTS"
	heading="Products."
	lede="Prices, stock and status. The text of a product is in content/products."
/>

{#each data.products as { id, name, shop } (id)}
	<form
		method="POST"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
	>
		<h2>{name}</h2>
		<p class="note">
			{#if !shop}
				NOT IN THE SHOP YET · SAVE A PRICE TO SHOW IT
			{:else}
				CHANGED {fmtDateTime(shop.updatedAt)}
				{#if shop.stock !== null && shop.stock <= 0}
					· SHOWN AS SOLD OUT, THE STOCK IS {shop.stock}
				{/if}
			{/if}
		</p>

		<input type="hidden" name="productId" value={id} />
		<input type="hidden" name="stockBefore" value={shop?.stock ?? ''} />
		<div class="fields">
			<label>
				Status
				<select name="status" value={shop?.status ?? 'coming-soon'}>
					<option value="available">Available</option>
					<option value="coming-soon">Coming soon</option>
					<option value="sold-out">Sold out</option>
				</select>
			</label>
			<label>
				Stock
				<input
					name="stock"
					type="number"
					step="1"
					value={shop?.stock ?? ''}
					placeholder="Not counted"
				/>
			</label>
			<label>
				Price in the EU, incl. VAT (€)
				<input name="priceIncl" inputmode="decimal" required value={euros(shop?.priceIncl)} />
			</label>
			<label>
				Price outside the EU (€)
				<input name="priceExcl" inputmode="decimal" required value={euros(shop?.priceExcl)} />
			</label>
			<label class="wide">
				Stripe product
				<input
					name="stripeProduct"
					value={shop?.stripeProduct ?? ''}
					placeholder="Empty: cannot be ordered"
					autocomplete="off"
					spellcheck="false"
				/>
			</label>
		</div>

		<div class="save">
			<Button type="submit">SAVE</Button>
			{#if form?.productId === id}
				<p class="note" role="status">{form.message}</p>
			{/if}
		</div>
	</form>
{:else}
	<p class="note">// NO PRODUCTS FOUND</p>
{/each}

<style>
	form {
		padding: 28px 0;
		border-top: 1px solid var(--rule);
	}
	h2 {
		margin: 0;
		font-size: var(--t-lede);
		font-weight: 500;
		color: var(--ink);
	}
	.note {
		margin: 6px 0 0;
		font-family: var(--mono);
		font-size: var(--t-micro);
		letter-spacing: 0.06em;
		color: var(--ink-faint);
	}
	.fields {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 16px;
		margin: 20px 0;

		@media (max-width: 600px) {
			grid-template-columns: 1fr;
		}
	}
	.wide {
		grid-column: 1 / -1;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 8px;
		font-family: var(--mono);
		font-size: var(--t-micro);
		letter-spacing: 0.06em;
		color: var(--ink-faint);
	}
	input,
	select {
		width: 100%;
		box-sizing: border-box;
		background: var(--paper);
		border: 1px solid var(--rule);
		border-radius: 4px;
		color: var(--ink);
		padding: 8px 12px;
		font-family: var(--mono);
		font-size: 16px;
	}
	.save {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 16px;
	}
	.save .note {
		margin: 0;
	}
</style>
