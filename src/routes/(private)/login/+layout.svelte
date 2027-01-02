<script lang="ts">
	import { Container } from '@dxlbnl/ui';
	import SEO from '#lib/ui/SEO.svelte';

	let { children } = $props();
</script>

<SEO title="Sign in" description="Sign in to the admin pages." noindex />

<Container size="lg">{@render children()}</Container>
