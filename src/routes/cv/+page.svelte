<script lang="ts">
	import CV from '#lib/ui/CV.svelte';
	import SEO from '#lib/ui/SEO.svelte';
	import type { Component } from 'svelte';
	import type { CVFrontmatter } from '#lib/types.ts';

	type Props = { data: { component: Component; metadata: CVFrontmatter } };
	let { data }: Props = $props();
</script>

<SEO
	title="CV"
	description="Alexander Esselink, fullstack web developer in Delft. 13+ years in TypeScript, React and Svelte, building data tools at FIOD and running Dexterlabs."
	type="website"
/>

<CV component={data.component} metadata={data.metadata} />
