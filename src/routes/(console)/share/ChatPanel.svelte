<script lang="ts">
	import { tick } from 'svelte';
	import { copyToClipboard } from '#lib/utils/clipboard.ts';
	import { Led } from '@dxlbnl/ui';
	import FileCard from './FileCard.svelte';
	import type { ChatEntry } from './types';

	type Props = {
		peerName: string;
		chat: ChatEntry[];
		isReconnecting?: boolean;
		/** The other device has proven to be the one we remember. */
		isKnown?: boolean;
		/** The connection is gone: only reading and downloading is left. */
		isClosed?: boolean;
		onsendtext: (content: string, secret: boolean) => void;
		onsendfiles: (files: File[]) => void;
		/** Present while the connection is being restored. Texts wait for it, files cannot. */
		onstop?: () => void;
	};
	let { peerName, chat, isReconnecting = false, isKnown = false, isClosed = false, onsendtext, onsendfiles, onstop }: Props = $props();

	let text: string = $state('');
	let isSecret: boolean = $state(false);
	let dragging: boolean = $state(false);
	let fileInput: HTMLInputElement | null = $state(null);
	let textareaEl: HTMLTextAreaElement | null = $state(null);
	let wrapEl: HTMLElement | null = $state(null);
	let sentinelEl: HTMLElement | null = $state(null);
	let composerEl: HTMLElement | null = $state(null);
	let atBottom: boolean = $state(true);
	let keyboardHeight: number = $state(0);

	function scrollToBottom(behavior: ScrollBehavior = 'instant') {
		if (!sentinelEl || !composerEl) return;
		const composerHeight = composerEl.getBoundingClientRect().height;
		const sentinelTop = sentinelEl.getBoundingClientRect().top;
		const visibleHeight = (window.visualViewport?.height ?? window.innerHeight);
		window.scrollTo({ top: window.scrollY + sentinelTop - (visibleHeight - composerHeight), behavior });
	}

	function fmtTime(d: Date) {
		return d.toLocaleTimeString('en-NL', { hour: '2-digit', minute: '2-digit' });
	}

	function send() {
		if (!text.trim()) return;
		onsendtext(text.trim(), isSecret);
		text = '';
		isSecret = false;
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		}
	}

	function onFileChange(e: Event) {
		const input = e.target as HTMLInputElement;
		if (input.files?.length) onsendfiles(Array.from(input.files));
		input.value = '';
	}

	function onDrop(e: DragEvent) {
		e.preventDefault();
		dragging = false;
		if (isClosed || onstop) return;
		if (e.dataTransfer?.files.length) onsendfiles(Array.from(e.dataTransfer.files));
	}

	function copy(content: string) {
		copyToClipboard(content);
	}

	$effect(() => {
		if (!sentinelEl) return;
		const margin = 80 + keyboardHeight;
		const obs = new IntersectionObserver(([entry]) => { atBottom = entry.isIntersecting; }, {
			rootMargin: `0px 0px -${margin}px 0px`,
			threshold: 0
		});
		obs.observe(sentinelEl);
		return () => obs.disconnect();
	});

	$effect(() => {
		const vv = window.visualViewport;
		if (!vv || !wrapEl) return;
		const viewport = vv;
		const wrap = wrapEl;
		function update() {
			keyboardHeight = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
			wrap.style.setProperty('--kbd', `${keyboardHeight}px`);
		}
		viewport.addEventListener('resize', update);
		viewport.addEventListener('scroll', update);
		return () => {
			viewport.removeEventListener('resize', update);
			viewport.removeEventListener('scroll', update);
			wrap.style.removeProperty('--kbd');
			keyboardHeight = 0;
		};
	});

	$effect(() => {
		void chat.length;
		tick().then(() => {
			if (atBottom) scrollToBottom();
		});
	});

	// Re-scroll when content height changes (e.g. images finishing load)
	$effect(() => {
		if (!wrapEl) return;
		const obs = new ResizeObserver(() => { if (atBottom) scrollToBottom(); });
		obs.observe(wrapEl);
		return () => obs.disconnect();
	});

	// Auto-grow textarea
	$effect(() => {
		void text;
		if (!textareaEl) return;
		textareaEl.style.height = 'auto';
		textareaEl.style.height = Math.min(textareaEl.scrollHeight, 160) + 'px';
	});
</script>

<div
	class="wrap"
	bind:this={wrapEl}
	class:dragover={dragging}
	ondragover={(e) => {
		e.preventDefault();
		dragging = true;
	}}
	ondragleave={() => (dragging = false)}
	ondrop={onDrop}
	role="region"
	aria-label="Chat"
>
	<div class="header">
		{#if isClosed}
			<Led color="danger" />
			<span>Disconnected from <strong>{peerName}</strong>. Save what you need before you try again.</span>
		{:else if isReconnecting}
			<Led color="amber" blink />
			<span>Connection lost. Reconnecting to <strong>{peerName}</strong>…</span>
			{#if onstop}<button class="btn-back" onclick={onstop} style="margin-left: auto;">stop</button>{/if}
		{:else}
			<Led color="ok" />
			<span>Connected to <strong>{peerName}</strong>{#if isKnown}{" "}(known device){/if}</span>
		{/if}
	</div>

	<div class="messages">
		{#each chat as entry (entry.id)}
			<div class="msg" class:out={entry.dir === 'out'} class:in={entry.dir === 'in'}>
				{#if entry.kind === 'text'}
					<div class="bubble" class:secret={entry.secret}>
						{#if entry.secret}
							<span class="secret-label"><Led color="amber" /> Secret</span>
							<span class="secret-text">{entry.content}</span>
							<div class="secret-actions">
								<button class="btn-del" onclick={() => copy(entry.content)}>Copy</button>
							</div>
						{:else}
							{entry.content}
						{/if}
					</div>
				{:else}
					<FileCard {entry} />
				{/if}
				<span class="ts">{fmtTime(entry.ts)}{#if entry.kind === 'text' && entry.isUnconfirmed}{" "}· may not have arrived{/if}</span>
			</div>
		{/each}
		<div bind:this={sentinelEl} aria-hidden="true" style="height:0;"></div>
	</div>

	{#if !atBottom && !isClosed}
		<button class="scroll-btn" onclick={() => scrollToBottom('smooth')}>↓ Bottom</button>
	{/if}

	{#if !isClosed}
		<div class="composer" class:secret-mode={isSecret} bind:this={composerEl}>
			{#if isSecret}
				<input
					type="password"
					class="field"
					bind:value={text}
					onkeydown={(e) => {
						if (e.key === 'Enter') {
							e.preventDefault();
							send();
						}
					}}
					placeholder="Secret message…"
				/>
			{:else}
				<textarea
					class="field"
					bind:value={text}
					bind:this={textareaEl}
					{onkeydown}
					placeholder="Message… (Shift+Enter for newline)"
					rows="1"
				></textarea>
			{/if}
			<div class="actions">
				<input
					type="file"
					multiple
					bind:this={fileInput}
					onchange={onFileChange}
					style="display:none"
				/>
				<button class="action-btn" onclick={() => fileInput?.click()} disabled={!!onstop} title="Attach file"
					>↑ Attach</button
				>
				<button
					class="action-btn"
					class:active={isSecret}
					onclick={() => (isSecret = !isSecret)}
					title={isSecret ? 'Disable secret mode' : 'Send as secret (blurred)'}
					>{isSecret ? '× Secret' : '+ Secret'}</button
				>
				<button class="btn-primary send-btn" onclick={send} disabled={!text.trim()}>Send</button>
			</div>
		</div>
	{/if}
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		flex: 1;
		background: var(--bg-elev);
		border: 1px solid var(--rule);
		border-radius: var(--radius-card);
		overflow: clip;
		transition: border-color 0.15s;
	}
	.wrap.dragover {
		border-color: var(--amber);
	}

	.header {
		position: sticky;
		top: 0;
		z-index: 10;
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 1.5);
		padding: calc(var(--u) * 2) calc(var(--u) * 3);
		border-bottom: 1px solid var(--rule);
		background: var(--bg-elev);
		font-family: var(--mono);
		font-size: var(--t-mono);
		color: var(--ink-dim);
	}

	.messages {
		padding: calc(var(--u) * 3);
		display: flex;
		flex-direction: column;
		gap: calc(var(--u) * 2);
		min-height: 150px;
	}

	.msg {
		display: flex;
		flex-direction: column;
		gap: 4px;
		max-width: 80%;
	}
	.msg.out {
		align-self: flex-end;
		align-items: flex-end;
	}
	.msg.in {
		align-self: flex-start;
		align-items: flex-start;
	}

	.bubble {
		background: var(--bg-sunken);
		border: 1px solid var(--rule);
		border-radius: var(--radius-card);
		padding: calc(var(--u) * 1.5) calc(var(--u) * 2);
		font-size: var(--t-body);
		color: var(--ink);
		white-space: pre-wrap;
		word-break: break-word;
		line-height: 1.5;
	}
	.msg.out .bubble {
		background: var(--bg-elev);
		border-color: var(--rule-strong);
	}
	.bubble.secret {
		display: flex;
		flex-direction: column;
		gap: calc(var(--u) * 1);
	}

	.secret-label {
		display: flex;
		align-items: center;
		gap: 4px;
		font-family: var(--mono);
		font-size: var(--t-micro);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--amber);
	}
	.secret-text {
		filter: blur(5px);
		user-select: none;
		word-break: break-all;
		max-width: 260px;
	}
	.secret-actions {
		display: flex;
		gap: calc(var(--u) * 1);
		flex-wrap: wrap;
	}

	.ts {
		font-family: var(--mono);
		font-size: var(--t-micro);
		color: var(--ink-faint);
	}

	.scroll-btn {
		position: fixed;
		bottom: calc(var(--kbd, 0px) + 96px);
		right: 24px;
		z-index: 20;
		font-family: var(--mono);
		font-size: var(--t-micro);
		letter-spacing: 0.08em;
		background: var(--bg-elev);
		border: 1px solid var(--rule-strong);
		border-radius: var(--radius);
		color: var(--ink-dim);
		cursor: pointer;
		padding: 6px 12px;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
		transition:
			color 0.15s,
			border-color 0.15s;
	}
	.scroll-btn:hover {
		color: var(--ink);
		border-color: var(--amber);
	}

	.composer {
		position: sticky;
		bottom: var(--kbd, 0px);
		z-index: 10;
		display: flex;
		flex-direction: column;
		gap: calc(var(--u) * 1);
		padding: calc(var(--u) * 2);
		border-top: 1px solid var(--rule);
		background: var(--bg-elev);
		transition: border-color 0.15s;
	}
	.composer.secret-mode {
		border-top-color: var(--amber);
	}

	.field {
		width: 100%;
		background: var(--bg-sunken);
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		color: var(--ink);
		font-family: var(--mono);
		font-size: var(--t-mono);
		padding: 9px calc(var(--u) * 2);
		resize: none;
		outline: none;
		line-height: 1.5;
		overflow-y: hidden;
		box-sizing: border-box;
		transition: border-color 0.15s;
	}
	.field:focus {
		border-color: var(--amber);
	}
	.composer.secret-mode .field {
		border-color: var(--amber);
	}

	.actions {
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 1);
	}

	.action-btn {
		font-family: var(--mono);
		font-size: var(--t-micro);
		letter-spacing: 0.08em;
		background: transparent;
		border: 1px solid var(--rule);
		border-radius: var(--radius);
		color: var(--ink-faint);
		cursor: pointer;
		padding: 4px 8px;
		flex-shrink: 0;
		transition:
			color 0.15s,
			border-color 0.15s;
	}
	.action-btn:hover {
		color: var(--ink-dim);
		border-color: var(--rule-strong);
	}
	.action-btn:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.action-btn.active {
		color: var(--amber);
		border-color: var(--amber);
	}

	.send-btn {
		margin-left: auto;
	}
</style>
