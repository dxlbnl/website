<script lang="ts">
	import { Button, PageHero } from '@dxlbnl/ui';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

{#if (form ?? data).status === 'ask'}
	<PageHero eyebrow="// ADMIN · ACCESS CONTROL" heading="One more step." lede="You opened the link in another browser than the one that asked for it.">
		<!-- Without an action, so the address keeps the page to go on to -->
		<form method="POST">
			<input type="hidden" name="token" value={data.token} />
			<Button type="submit">SIGN IN</Button>
		</form>
	</PageHero>
{:else}
	<PageHero eyebrow="// ADMIN · ACCESS CONTROL" heading="This link no longer works." lede="A link works once, for 15 minutes.">
		<Button as="a" href={resolve('login/')}>ASK FOR A NEW LINK</Button>
	</PageHero>
{/if}

<style>
	form {
		margin-top: 28px;
	}
</style>
