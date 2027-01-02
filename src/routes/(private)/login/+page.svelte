<script lang="ts">
	import { Button, Input, PageHero, Stack, Text } from '@dxlbnl/ui';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();

	const answers = {
		asked: 'If this address may sign in, a link is on its way. It works for 15 minutes.',
		'too-many': 'Too many tries. Wait fifteen minutes and try again.',
		'no-address': 'That is not an email address.'
	};
	// Keeps the page to go on to after signing in
	const next = $derived(page.url.searchParams.get('next'));
	const action = $derived(`?/askLink${next ? `&next=${encodeURIComponent(next)}` : ''}`);
</script>

<PageHero eyebrow="// ADMIN · ACCESS CONTROL" heading="Sign in." lede="You get a link by email.">
	<form method="POST" {action}>
		<Stack gap="md">
			<label>
				<Text variant="eyebrow">Email</Text>
				<Input name="email" type="email" autocomplete="email" required />
			</label>
			<div><Button type="submit">SEND ME A LINK</Button></div>
			{#if form?.answer}<p role="status">{answers[form.answer]}</p>{/if}
		</Stack>
	</form>
</PageHero>

<style>
	form {
		max-width: 400px;
		margin-top: 28px;
	}
	label {
		display: grid;
		gap: 8px;
	}
	p {
		margin: 0;
	}
</style>
