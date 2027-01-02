<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { Led, PageHero } from '@dxlbnl/ui';
	import SEO from '#lib/ui/SEO.svelte';
	import ShareSetup from './ShareSetup.svelte';
	import ShareWaiting from './ShareWaiting.svelte';
	import ShareApproval from './ShareApproval.svelte';
	import ShareInvite from './ShareInvite.svelte';
	import ChatPanel from './ChatPanel.svelte';
	import { createShare } from './share.svelte.ts';

	const share = createShare();

	onMount(() => share.init());
	onDestroy(() => share.destroy());

	// Handle ?s= session URL on load / URL change. Once per link: after a cancel the phase is idle
	// again while the URL can still hold the link.
	let handledLink = '';
	$effect(() => {
		const s = page.url.searchParams.get('s') ?? '';
		if (!s) handledLink = '';
		if (!s || s === handledLink || share.phase !== 'idle' || !share.myDeviceId) return;
		handledLink = s;
		share.handleUrlJoin(s);
	});

	// Start pending poll once device is ready and no session URL is present
	$effect(() => {
		if (share.myDeviceId && !page.url.searchParams.get('s')) share.startPendingPoll();
	});

	/**
	 * Resets share state AND updates SvelteKit's page.url to remove ?s=.
	 * history.replaceState alone doesn't update page.url, so the ?s= $effect
	 * would re-fire after reset and re-attempt the same failing session.
	 */
	function handleReset() {
		share.reset();
		if (page.url.searchParams.size > 0) {
			goto(location.pathname, { shallow: true, replace: true });
		}
	}
</script>

<SEO
	title="Share"
	description="Send text or files directly to another device. Peer-to-peer, no copy on a server."
/>

<svelte:window onpagehide={share.leavePage} />
<!-- A phone can close a page in the background without telling it. -->
<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState === 'hidden') share.saveSnapshot();
	}}
/>

<div class="wrap">
	<PageHero
		eyebrow="// TOOLS · SHARE"
		heading="Share."
		lede="Easily share text and files across your devices. They go straight from one to the other and are not stored on the server."
	/>

	{#if share.phase === 'idle'}
		<ShareSetup
			name={share.myName}
			trustedPeers={share.trustedPeers}
			nearbySessions={share.nearbySessions}
			onstart={(name) => share.startSession(name)}
			onjoin={(id) => share.joinSession(id, share.myName || 'Guest')}
			onstartdirected={(peer) => share.startSession(share.myName || 'Host', peer.id)}
			onforget={share.removeTrusted}
		/>
	{:else if share.phase === 'guest-setup'}
		<ShareSetup
			name={share.myName}
			trustedPeers={share.trustedPeers}
			isJoining={true}
			onstart={share.startGuestSession}
			onforget={share.removeTrusted}
		/>
	{:else if share.phase === 'offering' || share.phase === 'guest-init' || share.phase === 'guest-answering' || share.phase === 'connecting'}
		<div class="status">
			<Led color="amber" blink />
			<span>
				{share.phase === 'offering'
					? 'Setting up connection…'
					: share.phase === 'guest-answering'
						? 'Asking to join…'
						: share.phase === 'connecting'
							? 'Establishing connection…'
							: 'Connecting…'}
			</span>
			<button class="btn-back" onclick={handleReset} style="margin-left: auto;">cancel</button>
		</div>
	{:else if share.phase === 'waiting'}
		<ShareWaiting
			shareUrl={share.shareUrl}
			targetPeerName={share.directedTo || undefined}
		/>
		<div style="margin-top: 12px;">
			<button class="btn-ghost" onclick={handleReset}>← cancel session</button>
		</div>
	{:else if share.phase === 'guest-invited'}
		<ShareInvite
			peerName={share.approvalPeerName}
			onaccept={() => share.joinSession(share.sessionId, share.myName || 'Guest')}
			ondecline={share.declineInvite}
		/>
	{:else if share.phase === 'approving'}
		<ShareApproval
			peerName={share.approvalPeerName}
			isKnown={share.isKnownPeer}
			onallow={(remember) => share.approveGuest(remember)}
			ondeny={share.denyGuest}
		/>
	{:else if share.phase === 'guest-waiting'}
		<div class="status">
			<Led color="amber" blink />
			<span>Waiting for host approval…</span>
			<button class="btn-back" onclick={handleReset} style="margin-left: auto;">cancel</button>
		</div>
	{:else if share.phase === 'denied'}
		<div class="status">
			<Led color="danger" />
			<span>Connection was declined.</span>
			<button class="btn-back" onclick={handleReset} style="margin-left: auto;">↩ try again</button>
		</div>
	{:else if share.phase === 'error'}
		<div class="status">
			<Led color="danger" /> <span>{share.errorMsg}</span>
			<button class="btn-back" onclick={handleReset} style="margin-left: auto;">↩ try again</button>
		</div>
	{/if}

	{#if share.phase === 'connected' || share.phase === 'recovering' || (share.phase === 'error' && share.chat.length > 0)}
		<ChatPanel
			peerName={share.peerName}
			chat={share.chat}
			isReconnecting={share.isReconnecting}
			isKnown={share.isKnownPeer}
			isClosed={share.phase === 'error'}
			onsendtext={share.sendText}
			onsendfiles={share.sendFiles}
			onstop={share.phase === 'recovering' ? share.stopRecovery : undefined}
		/>
	{/if}
</div>

<style>
	.wrap {
		max-width: 1440px;
		margin: 0 auto;
		padding: 0 32px 80px;
		container-type: inline-size;

		@media (max-width: 720px) {
			padding: 0 16px 56px;
		}
	}

	.status {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 24px 0;
		font-family: var(--mono);
		font-size: var(--t-mono);
		letter-spacing: 0.06em;
		color: var(--ink-dim);
		border-bottom: 1px solid var(--rule);
	}
</style>
