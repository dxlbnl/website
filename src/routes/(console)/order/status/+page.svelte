<script lang="ts">
	import { Button, Container, Inline, Led, PageHero, Stack, Text } from '@dxlbnl/ui';
	import { resolve } from '$app/paths';
	import SEO from '#lib/ui/SEO.svelte';
	import Signature from '#lib/Signature.svelte';
	import { fmtCents, fmtDate } from '#lib/utils/fmt.ts';
	import { orderProgress } from '#lib/utils/order.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const order = $derived(data.order);
	const progress = $derived(orderProgress(order));
	const address = $derived.by(() => {
		const to = order.shippingAddress;
		if (!to) return [];
		return [
			order.shippingName,
			to.line1,
			to.line2,
			`${to.postal_code} ${to.city}`.trim(),
			to.state,
			to.country
		].filter(Boolean);
	});
</script>

<SEO title="Your order" description="The status of your order." noindex />

<Container size="lg">
	<PageHero heading={progress.heading} lede={progress.text}>
		{#snippet eyebrow()}
			<Inline gap="xs">
				<Led color={progress.tone} />
				<Text variant="eyebrow" color={progress.tone}>ORDER #{order.id}</Text>
			</Inline>
		{/snippet}
	</PageHero>

	<Stack gap="lg">
		<dl>
			<dt>Product</dt>
			<dd>{data.productName}{order.isPreorder ? ' (pre-order)' : ''}</dd>
			<dt>Ordered on</dt>
			<dd>{fmtDate(order.createdAt)}</dd>
			<dt>Total</dt>
			<dd>{fmtCents(order.amountTotal, order.currency)}</dd>
			{#if address.length > 0}
				<dt>Ships to</dt>
				<dd>
					{#each address as line, i (i)}
						<span>{line}</span>
					{/each}
				</dd>
			{/if}
		</dl>
		<p>Something wrong, or a question? Reply to the confirmation email.</p>
		<div>
			<Button as="a" href={resolve('catalogue/')} variant="back">← BACK TO CATALOGUE</Button>
		</div>
	</Stack>
</Container>

<Container size="lg">
	<Signature />
</Container>

<style>
	dl {
		display: grid;
		grid-template-columns: minmax(96px, 160px) 1fr;
		margin: 0;
		border-top: 1px solid var(--rule);
	}
	dt,
	dd {
		margin: 0;
		padding: 14px 0;
		border-bottom: 1px solid var(--rule);
	}
	dt {
		font-family: var(--mono);
		font-size: var(--t-mono);
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--ink-faint);
	}
	dd {
		color: var(--ink);
		overflow-wrap: anywhere;
	}
	dd span {
		display: block;
	}
	p {
		margin: 0;
		color: var(--ink-dim);
	}
</style>
