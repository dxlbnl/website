<script lang="ts">
	import { Led } from '@dxlbnl/ui';

	type Props = {
		peerName: string;
		/** It has proven to be the device we remember. */
		isKnown: boolean;
		onallow: (remember: boolean) => void;
		ondeny: () => void;
	};
	let { peerName, isKnown, onallow, ondeny }: Props = $props();

	let remember: boolean = $state(false);
</script>

<div class="panel">
	<div class="status">
		<Led color="amber" blink />
		<strong>{peerName}</strong> wants to connect{#if isKnown}&nbsp;(known device){/if}
	</div>
	<label class="remember">
		<input type="checkbox" bind:checked={remember} />
		<span>Remember this device and let it in without asking</span>
	</label>
	<div class="btns">
		<button class="btn-primary" onclick={() => onallow(remember)}>Allow</button>
		<button class="btn-del" onclick={ondeny}>Deny</button>
	</div>
</div>

<style>
	.panel {
		display: flex;
		flex-direction: column;
		gap: calc(var(--u) * 3);
		padding: calc(var(--u) * 4);
		background: var(--bg-elev);
		border: 1px solid var(--rule);
		border-radius: var(--radius-card);
		max-width: 520px;
	}

	.status {
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 1.5);
		font-family: var(--mono);
		font-size: var(--t-mono);
		color: var(--ink-dim);
	}


	.remember {
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 1.5);
		font-family: var(--mono);
		font-size: var(--t-mono);
		color: var(--ink-dim);
		cursor: pointer;
	}

	.btns {
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 2);
	}
</style>
