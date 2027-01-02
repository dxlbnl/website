import type { Component } from 'svelte';
import type { PageLoad } from './$types';

const bodies = import.meta.glob<Component>('/content/products/*.md', { import: 'default' });

export const load: PageLoad = async ({ data }) => ({
	...data,
	component: await bodies[`/content/products/${data.product.id}.md`]()
});
