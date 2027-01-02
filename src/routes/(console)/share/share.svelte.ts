import { SvelteMap } from 'svelte/reactivity';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { SHARE_KEY_HEADER, SHARE_SESSION_TTL_MS } from '#lib/share.ts';
import { checkProof, createProof, createSecret, type Side } from './pairing.ts';
import type { ShareState, ChatEntry, MsgFile, TrustedPeer } from './types';

// ─────────────────────────────────────────────────────────────────
// Pure exports (used directly in tests)
// ─────────────────────────────────────────────────────────────────

export const VALID_TRANSITIONS: Record<ShareState, ShareState[]> = {
	idle: ['offering', 'guest-setup', 'guest-invited', 'guest-init'],
	offering: ['waiting', 'error', 'idle'],
	// back to 'offering' when the link expired and a new one is made
	waiting: ['approving', 'connecting', 'offering', 'idle', 'error'],
	approving: ['connecting', 'waiting', 'error'],
	'guest-setup': ['guest-init', 'idle'],
	'guest-init': ['guest-answering', 'error'],
	'guest-answering': ['guest-waiting', 'error'],
	'guest-waiting': ['connecting', 'denied', 'error'],
	'guest-invited': ['guest-init', 'idle'],
	// back to 'waiting' when the guest left just before the approval
	connecting: ['connected', 'waiting', 'error'],
	connected: ['recovering', 'error', 'idle'],
	recovering: ['connected', 'error'],
	denied: ['idle'],
	error: ['idle'],
};

/** How long each step may take. Every wait in this tool ends here or with an answer. */
export const TIME_LIMITS: Partial<Record<ShareState, { ms: number; message: string }>> = {
	offering: { ms: 15_000, message: 'The server does not respond' },
	waiting: { ms: SHARE_SESSION_TTL_MS, message: 'The link has expired' },
	approving: { ms: SHARE_SESSION_TTL_MS, message: 'The session has expired' },
	'guest-init': { ms: 15_000, message: 'The server does not respond' },
	'guest-answering': { ms: 20_000, message: 'The server does not respond' },
	'guest-waiting': { ms: SHARE_SESSION_TTL_MS, message: 'Host did not approve in time' },
	connecting: { ms: 30_000, message: 'Could not connect' },
	recovering: { ms: SHARE_SESSION_TTL_MS, message: 'Connection lost' },
};

/** How long one attempt to recover waits for the other side, before it starts over. */
const RECOVERY_STEP_MS = 30_000;

export function isValidTransition(from: ShareState, to: ShareState): boolean {
	return (VALID_TRANSITIONS[from] ?? []).includes(to);
}

/** Assemble indexed chunks, discarding undefined holes left by out-of-order delivery. */
export function assembleChunks(chunks: (ArrayBuffer | undefined)[]): ArrayBuffer[] {
	return chunks.filter((c): c is ArrayBuffer => c !== undefined);
}

export function binaryToBase64(buf: Uint8Array): string {
	const parts: string[] = [];
	for (let i = 0; i < buf.length; i += 8192) {
		parts.push(String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + 8192)) as number[]));
	}
	return btoa(parts.join(''));
}

export function base64ToBinary(b64: string): Uint8Array {
	const s = atob(b64);
	const out = new Uint8Array(s.length);
	for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
	return out;
}

/** Non-overlapping async poll loop. Runs until the tick is done or the signal is aborted. */
export async function pollLoop(
	signal: AbortSignal,
	tick: () => Promise<'done' | 'continue'>,
	intervalMs: number
): Promise<'done' | 'aborted'> {
	while (!signal.aborted) {
		const result = await tick().catch((): 'continue' => 'continue');
		if (result === 'done') return 'done';
		if (signal.aborted) return 'aborted';
		await new Promise<void>((r) => setTimeout(r, intervalMs));
	}
	return 'aborted';
}

/** Waits for the data channel buffer to drain, with an absolute timeout. */
export async function waitForBuffer(
	dc: Pick<RTCDataChannel, 'readyState' | 'bufferedAmount'> | null,
	timeoutMs = 5000
): Promise<void> {
	if (!dc || dc.bufferedAmount < 1024 * 1024 * 4) return;
	const deadline = Date.now() + timeoutMs;
	return new Promise<void>((resolve) => {
		const check = () => {
			if (
				!dc ||
				dc.readyState !== 'open' ||
				dc.bufferedAmount < 1024 * 1024 * 2 ||
				Date.now() > deadline
			)
				resolve();
			else setTimeout(check, 50);
		};
		check();
	});
}

export const MsgTextSchema = z.object({
	type: z.literal('text'),
	id: z.string().optional(),
	content: z.string(),
	secret: z.boolean().optional(),
});
export const MsgFileStartSchema = z.object({
	type: z.literal('file-start'),
	id: z.string(),
	name: z.string(),
	size: z.number(),
	mimeType: z.string(),
	totalChunks: z.number(),
});
export const MsgFileChunkSchema = z.object({
	type: z.literal('file-chunk'),
	id: z.string(),
	data: z.string(),
	index: z.number().optional(),
	total: z.number().optional(),
});
export const MsgFileEndSchema = z.object({ type: z.literal('file-end'), id: z.string() });
/** The host offers a secret to a device it wants to remember. */
export const MsgPairSchema = z.object({
	type: z.literal('pair'),
	secret: z.string().regex(/^[\w-]{43}$/),
});
export const MsgPairedSchema = z.object({ type: z.literal('paired') });
/** The host agrees with the guest how they find each other again after an outage. */
export const MsgResumeSchema = z.object({
	type: z.literal('resume'),
	room: z.string().regex(/^[\w-]{21,36}$/),
	secret: z.string().regex(/^[\w-]{43}$/),
});
/** A text or a whole file has arrived. */
export const MsgGotSchema = z.object({ type: z.literal('got'), id: z.string() });
/** The other side leaves on purpose, so there is nothing to recover. */
export const MsgByeSchema = z.object({ type: z.literal('bye') });
export const AnyMsg = z.discriminatedUnion('type', [
	MsgTextSchema,
	MsgFileStartSchema,
	MsgFileChunkSchema,
	MsgFileEndSchema,
	MsgPairSchema,
	MsgPairedSchema,
	MsgResumeSchema,
	MsgGotSchema,
	MsgByeSchema,
]);

/** One half of the WebRTC handshake, with the proof of a device that is already known. */
const HandshakeSchema = z.object({
	type: z.enum(['offer', 'answer']),
	sdp: z.string(),
	proof: z.string().optional(),
});

type JoinRequest = { id: string; offer: string; peerName?: string | null; deviceId?: string | null };

// ─────────────────────────────────────────────────────────────────
// Reactive session factory
// ─────────────────────────────────────────────────────────────────

export function createShare() {
	let phase: ShareState = $state('idle');
	let isReconnecting = $state(false);
	let myName = $state('');
	let myDeviceId = $state('');
	let peerName = $state('');
	let sessionId = $state('');
	let shareUrl = $state('');
	let errorMsg = $state('');
	let approvalPeerName = $state('');
	/** The device on the other side has proven that it is the one we remember. */
	let isKnownPeer = $state(false);
	let trustedPeers: TrustedPeer[] = $state([]);
	let chat: ChatEntry[] = $state([]);
	let directedTo = $state('');
	let nearbySessions: { id: string; hostName: string; hostDeviceId: string }[] = $state([]);
	/** Session ID stored when a guest-join URL is detected, so guest-setup screen can use it. */
	let guestJoinSessionId = '';
	let pc: RTCPeerConnection | null = null;
	let dc: RTCDataChannel | null = null;
	let pollAbort: AbortController | null = null;
	let pendingPollAbort: AbortController | null = null;
	let role: Side | null = null;
	/** Shows the server which side of the session we are. */
	let sessionKey = '';
	/** The id the other device goes by. Without a proof it is only a claim. */
	let peerDeviceId = '';
	let joinRequest: JoinRequest | null = null;
	let newSecret = '';
	/** For this connection only, and never stored. Both sides have it once they are connected. */
	let resume: { room: string; secret: string } | null = null;
	/** What we sent and the other side has not confirmed: texts to send again, and files. */
	const unconfirmed = new Map<string, string | MsgFile>();
	let limitTimer: ReturnType<typeof setTimeout> | undefined;
	/** Goes up when a session starts or ends, so work of an earlier one can see that it is stale. */
	let attempt = 0;
	const inFlight = new SvelteMap<
		string,
		{ meta: MsgFile; chunks: (ArrayBuffer | undefined)[]; total: number }
	>();

	// ── localStorage ───────────────────────────────────────────────

	function lsGet(key: string): string | null {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	}
	function lsSet(key: string, val: string) {
		try {
			localStorage.setItem(key, val);
		} catch {
			/* */
		}
	}

	// ── Trust ──────────────────────────────────────────────────────

	function findPeer(id: string | null | undefined) {
		return trustedPeers.find((p) => p.id === id);
	}
	function savePeer(peer: TrustedPeer) {
		if (!peer.id || peer.id === myDeviceId) return;
		trustedPeers = [...trustedPeers.filter((p) => p.id !== peer.id), peer];
		lsSet('share-trusted', JSON.stringify(trustedPeers));
	}
	function removeTrustedById(id: string) {
		trustedPeers = trustedPeers.filter((p) => p.id !== id);
		lsSet('share-trusted', JSON.stringify(trustedPeers));
	}

	/** Our half of the handshake, signed when we share a secret with the other side. */
	async function signedHandshake(conn: RTCPeerConnection, side: Side, secret?: string) {
		const { type, sdp } = conn.localDescription!;
		const proof = secret ? await createProof(secret, side, sessionId, sdp) : undefined;
		return JSON.stringify({ type, sdp, proof });
	}

	async function createOffer(conn: RTCPeerConnection, secret?: string) {
		openChannel(conn.createDataChannel('share'));
		await conn.setLocalDescription(await conn.createOffer());
		await waitIce(conn);
		return signedHandshake(conn, 'guest', secret);
	}

	async function createAnswer(
		conn: RTCPeerConnection,
		offer: z.infer<typeof HandshakeSchema>,
		secret?: string
	) {
		conn.ondatachannel = (e: RTCDataChannelEvent) => openChannel(e.channel);
		await conn.setRemoteDescription({ type: offer.type, sdp: offer.sdp });
		await conn.setLocalDescription(await conn.createAnswer());
		await waitIce(conn);
		return signedHandshake(conn, 'host', secret);
	}

	// ── State machine ──────────────────────────────────────────────

	function transition(next: ShareState) {
		if (!isValidTransition(phase, next)) {
			console.warn(`[Share] transition blocked: ${phase} → ${next}`);
			return;
		}
		console.log(`[Share] ${phase} → ${next}`);
		phase = next;
		startLimit();
	}

	/** Starts the clock of the current step. A new step or a reset replaces it. */
	function startLimit() {
		clearTimeout(limitTimer);
		const limit = TIME_LIMITS[phase];
		if (!limit) return;
		limitTimer = setTimeout(() => {
			if (phase === 'waiting') hostSessionExpired();
			else fail(limit.message);
		}, limit.ms);
	}

	// ── Poll helpers ───────────────────────────────────────────────

	function stopPoll() {
		pollAbort?.abort();
		pollAbort = null;
	}
	function stopPendingPoll() {
		pendingPollAbort?.abort();
		pendingPollAbort = null;
	}

	// ── ICE gathering ──────────────────────────────────────────────

	function waitIce(conn: RTCPeerConnection): Promise<void> {
		return new Promise<void>((resolve) => {
			if (conn.iceGatheringState === 'complete') {
				resolve();
				return;
			}
			let done = false;
			const finish = () => {
				if (!done) {
					done = true;
					resolve();
				}
			};
			conn.addEventListener('icegatheringstatechange', () => {
				if (conn.iceGatheringState === 'complete') finish();
			});
			conn.addEventListener('icecandidate', (e) => {
				if (e.candidate === null) {
					finish(); // null = gathering complete
				} else if (e.candidate.type === 'relay' || e.candidate.type === 'srflx') {
					finish(); // good-enough candidate found, don't wait for full gathering
				}
			});
			// Absolute fallback — 3 s covers slow STUN servers
			setTimeout(finish, 3000);
		});
	}

	// ── RTCPeerConnection ──────────────────────────────────────────

	/** Closes the current connection without triggering its handlers. */
	function closeConnection() {
		if (dc) {
			dc.onopen = null;
			dc.onclose = null;
			dc.onerror = null;
			dc.onmessage = null;
			dc = null;
		}
		if (pc) {
			pc.onconnectionstatechange = null;
			pc.ondatachannel = null;
			pc.close();
			pc = null;
		}
	}

	/** Tells the other side that we leave. The connection stays a moment to deliver that. */
	function sayBye() {
		resume = null;
		if (dc?.readyState !== 'open') return;
		dc.send(JSON.stringify({ type: 'bye' }));
		const conn = pc;
		pc = null;
		if (conn) {
			conn.onconnectionstatechange = null;
			conn.ondatachannel = null;
			setTimeout(() => conn.close(), 500);
		}
	}

	/** Ends a connection that was in use. The chat stays, so received files can still be saved. */
	function connectionLost(message: string) {
		cleanupInFlight();
		if (phase === 'connected' && resume) void recover();
		else fail(message);
	}

	function mkPc() {
		closeConnection();
		const conn = new RTCPeerConnection({
			iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
		});
		pc = conn;
		conn.onconnectionstatechange = () => {
			if (conn !== pc) return;
			const state = conn.connectionState;
			console.log(`[Share] RTCPeerConnection state → ${state}`);
			if (phase === 'recovering') return; // recover() watches this one itself
			if (state === 'failed') {
				if (phase === 'connected') connectionLost('Connection lost');
				else fail(`Could not connect to ${peerName}`);
			} else if (state === 'disconnected') {
				isReconnecting = true;
			} else if (state === 'connected') {
				isReconnecting = false;
			}
		};
		return conn;
	}

	function cleanupInFlight() {
		for (const [id] of inFlight) {
			const e = chat.find((c): c is MsgFile => c.id === id && c.kind === 'file');
			if (e) e.progress = -1;
		}
		inFlight.clear();
		for (const [id, sent] of unconfirmed) {
			if (typeof sent === 'string') continue;
			sent.progress = -1;
			unconfirmed.delete(id);
		}
	}

	function openChannel(ch: RTCDataChannel) {
		dc = ch;
		const onOpen = () => {
			if (phase === 'connected') return;
			console.log('[Share] data channel open');
			isReconnecting = false;
			transition('connected');
			stopPoll();
			stopPendingPoll();
			// The handshake is done: the server can forget the session.
			if (role === 'host') endSession();
			if (newSecret) ch.send(JSON.stringify({ type: 'pair', secret: newSecret }));
			if (role === 'host' && !resume) {
				resume = { room: nanoid(32), secret: createSecret() };
				ch.send(JSON.stringify({ type: 'resume', ...resume }));
			}
			for (const sent of unconfirmed.values()) if (typeof sent === 'string') ch.send(sent);
		};
		ch.onopen = onOpen;
		if (ch.readyState === 'open') onOpen();
		ch.onmessage = (e: MessageEvent) => void onMessage(e.data as string);
		ch.onclose = () => {
			console.log('[Share] data channel closed');
			if (phase === 'recovering') return;
			connectionLost('Connection closed by peer');
		};
		ch.onerror = (e) => {
			console.error('[Share] data channel error', e);
			if (phase === 'recovering') return;
			connectionLost('Connection closed by peer');
		};
	}

	// ── Message handling ───────────────────────────────────────────

	async function onMessage(raw: string) {
		let parsed: unknown;
		try {
			parsed = JSON.parse(raw);
		} catch {
			return;
		}
		const result = AnyMsg.safeParse(parsed);
		if (!result.success) return;
		const msg = result.data;

		if (msg.type === 'text') {
			if (msg.id) dc?.send(JSON.stringify({ type: 'got', id: msg.id }));
			// Sent again, because our confirmation got lost.
			if (chat.some((c) => c.id === msg.id)) return;
			chat.push({
				kind: 'text',
				id: msg.id ?? nanoid(8),
				content: msg.content,
				secret: !!msg.secret,
				dir: 'in',
				ts: new Date(),
			});
		} else if (msg.type === 'got') {
			unconfirmed.delete(msg.id);
		} else if (msg.type === 'bye') {
			resume = null;
			connectionLost(`${peerName} has left`);
		} else if (msg.type === 'resume') {
			if (role === 'guest') resume = { room: msg.room, secret: msg.secret };
		} else if (msg.type === 'pair') {
			// We can now prove who we are to this host. It may not connect to us without asking.
			if (role !== 'guest' || isKnownPeer) return;
			savePeer({ id: peerDeviceId, name: peerName, secret: msg.secret });
			dc?.send(JSON.stringify({ type: 'paired' }));
		} else if (msg.type === 'paired') {
			if (!newSecret) return;
			savePeer({ id: peerDeviceId, name: peerName, secret: newSecret, autoApprove: true });
			newSecret = '';
		} else if (msg.type === 'file-start') {
			const totalChunks =
				typeof msg.totalChunks === 'number' && msg.totalChunks > 0 ? msg.totalChunks : 1;
			const entry = $state<MsgFile>({
				kind: 'file',
				id: msg.id,
				name: msg.name,
				size: msg.size,
				mimeType: msg.mimeType,
				dir: 'in',
				ts: new Date(),
				progress: 0,
			});
			inFlight.set(entry.id, { meta: entry, chunks: [], total: totalChunks });
			chat.push(entry);
		} else if (msg.type === 'file-chunk') {
			const f = inFlight.get(msg.id);
			if (!f) return;
			// Use the index field to store in correct slot (fixes out-of-order corruption)
			const idx = msg.index ?? f.chunks.length;
			f.chunks[idx] = base64ToBinary(msg.data).buffer as ArrayBuffer;
			const received = f.chunks.filter(Boolean).length;
			const e = chat.find((c): c is MsgFile => c.id === msg.id && c.kind === 'file');
			if (e) e.progress = received / f.total;
		} else if (msg.type === 'file-end') {
			const f = inFlight.get(msg.id);
			if (!f) return;
			dc?.send(JSON.stringify({ type: 'got', id: msg.id }));
			const blob = new Blob(assembleChunks(f.chunks), { type: f.meta.mimeType });
			const blobUrl = URL.createObjectURL(blob);
			const e = chat.find((c): c is MsgFile => c.id === msg.id && c.kind === 'file');
			if (e) {
				e.progress = 1;
				e.blobUrl = blobUrl;
				if (f.meta.mimeType.startsWith('text/') || f.meta.mimeType === 'application/json') {
					e.textPreview = (await blob.text()).split('\n').slice(0, 12).join('\n');
				}
			}
			inFlight.delete(msg.id);
		}
	}

	// ── Server ─────────────────────────────────────────────────────

	function api(id: string, key: string, method = 'GET', body?: unknown) {
		return fetch(`/api/share/${id}`, {
			method,
			headers: {
				'content-type': 'application/json',
				...(key && { [SHARE_KEY_HEADER]: key }),
			},
			body: body === undefined ? undefined : JSON.stringify(body),
			keepalive: method === 'DELETE',
		});
	}

	async function errorOf(res: Response, fallback: string) {
		const body = (await res.json().catch(() => ({}))) as { message?: string };
		return new Error(body.message ?? fallback);
	}

	/** Host: the link stops working. Guest: the host no longer sees us waiting. */
	function endSession() {
		if (sessionId && sessionKey) {
			void api(sessionId, sessionKey, 'DELETE').catch(() => null);
		}
		sessionKey = '';
	}

	function poll(tick: () => Promise<'done' | 'continue'>) {
		stopPoll();
		const ac = new AbortController();
		pollAbort = ac;
		void pollLoop(ac.signal, tick, 2000);
		return ac.signal;
	}

	// ── Host-side polling ──────────────────────────────────────────

	/** Looks for a guest, and while the host decides, whether that guest is still there. */
	function pollHost() {
		const signal = poll(async () => {
			const res = await api(sessionId, sessionKey);
			if (signal.aborted) return 'done';
			if (res.status === 404) {
				hostSessionExpired();
				return 'done';
			}
			if (!res.ok) return 'continue';
			const data = (await res.json()) as { request: JoinRequest | null; declined?: boolean };
			if (signal.aborted) return 'done';

			if (directedTo && data.declined) {
				fail(`${directedTo} declined`);
				return 'done';
			}
			if (phase === 'approving' && data.request?.id !== joinRequest?.id) {
				console.log('[Share] pollHost: guest left');
				transition('waiting');
			}
			if (phase === 'waiting' && data.request) await receiveRequest(data.request, signal);
			return 'continue';
		});
	}

	async function receiveRequest(request: JoinRequest, signal: AbortSignal) {
		const peer = findPeer(request.deviceId);
		const offer = parseHandshake(request.offer);
		const isProven = await checkProof(peer?.secret, offer?.proof, 'guest', sessionId, offer?.sdp ?? '');
		if (signal.aborted) return;

		joinRequest = request;
		peerDeviceId = request.deviceId ?? '';
		approvalPeerName = request.peerName || 'Guest';
		isKnownPeer = isProven;
		console.log(`[Share] pollHost: "${approvalPeerName}" asks to join (known=${isProven})`);
		if (isProven && peer?.autoApprove) await approveGuest();
		else transition('approving');
	}

	function parseHandshake(raw: string | null | undefined) {
		try {
			return HandshakeSchema.parse(JSON.parse(raw ?? ''));
		} catch {
			return null;
		}
	}

	/** The link is no longer valid: make a new one, or stop when one device was invited. */
	function hostSessionExpired() {
		if (phase === 'approving') fail('The session has expired');
		else if (directedTo) fail(`${directedTo} did not respond`);
		else void startSession(myName);
	}

	// ── Guest-side polling ─────────────────────────────────────────

	function pollGuest(conn: RTCPeerConnection) {
		const signal = poll(async () => {
			const res = await api(sessionId, sessionKey);
			if (signal.aborted) return 'done';
			if (res.status === 404) {
				fail('Session closed by host');
				return 'done';
			}
			if (!res.ok && res.status !== 403) return 'continue';
			const data = (await res.json()) as { approved?: boolean; denied?: boolean; answer?: string };
			if (signal.aborted) return 'done';

			// 403: denied, and another guest has already taken our place.
			if (res.status === 403 || data.denied) {
				sessionKey = '';
				closeConnection();
				transition('denied');
				return 'done';
			}
			if (!data.approved) return 'continue';
			await acceptAnswer(conn, data.answer);
			return 'done';
		});
	}

	async function acceptAnswer(conn: RTCPeerConnection, raw: string | undefined) {
		const mine = attempt;
		try {
			const answer = parseHandshake(raw);
			if (!answer) throw new Error('Invalid answer from the host');
			const secret = findPeer(peerDeviceId)?.secret;
			isKnownPeer = await checkProof(secret, answer.proof, 'host', sessionId, answer.sdp);
			if (mine !== attempt) return;
			if (secret && !isKnownPeer) {
				throw new Error(
					`Could not confirm that this is ${peerName}. If it is, remove it from your devices and connect again`
				);
			}
			transition('connecting');
			await conn.setRemoteDescription({ type: answer.type, sdp: answer.sdp });
		} catch (e) {
			if (mine === attempt) fail(e);
		}
	}

	// ── Pending poll (idle discovery) ──────────────────────────────

	function startPendingPollFn() {
		stopPendingPoll();
		if (!myDeviceId) return;
		const ac = new AbortController();
		pendingPollAbort = ac;

		const run = async () => {
			while (!ac.signal.aborted) {
				if (phase === 'idle') {
					const res = await fetch(`/api/share/pending?for=${myDeviceId}`).catch(() => null);
					if (!ac.signal.aborted && res?.ok) {
						const data = (await res.json()) as {
							invite: { id: string; hostName: string; hostDeviceId: string } | null;
							nearby: { id: string; hostName: string; hostDeviceId: string }[];
						};
						nearbySessions = data.nearby;
						// Only a device we know can invite us.
						if (data.invite && findPeer(data.invite.hostDeviceId) && phase === 'idle') {
							stopPendingPoll();
							sessionId = data.invite.id;
							approvalPeerName = data.invite.hostName;
							transition('guest-invited');
							return;
						}
					}
				}
				await new Promise<void>((r) => setTimeout(r, 3000));
			}
		};
		void run();
	}

	// ── Session management ─────────────────────────────────────────

	async function startSession(name: string, targetDeviceId?: string) {
		console.log(`[Share] startSession name="${name}" directed=${targetDeviceId ?? 'no'}`);
		stopPoll();
		myName = name;
		lsSet('share-name', name);
		directedTo = targetDeviceId ? (findPeer(targetDeviceId)?.name ?? '') : '';
		transition('offering');
		const mine = ++attempt;
		role = 'host';
		try {
			const res = await fetch('/api/share', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					hostName: name,
					hostDeviceId: myDeviceId || undefined,
					targetDeviceId,
				}),
			});
			if (!res.ok) throw new Error('Failed to create session');
			const { id, key } = (await res.json()) as { id: string; key: string };
			if (mine !== attempt) {
				// Cancelled while the server was creating it.
				void api(id, key, 'DELETE').catch(() => null);
				return;
			}
			sessionId = id;
			sessionKey = key;
			shareUrl = `${window.location.origin}/share/?s=${id}`;
			transition('waiting');
			pollHost();
		} catch (e) {
			if (mine === attempt) fail(e);
		}
	}

	async function joinSession(id: string, guestName: string) {
		console.log(`[Share] joinSession id=${id} name="${guestName}"`);
		stopPendingPoll();
		stopPoll();
		transition('guest-init');
		const mine = ++attempt;
		role = 'guest';
		try {
			const res = await api(id, '');
			if (!res.ok) throw new Error('Session not found');
			const host = (await res.json()) as { hostName?: string; hostDeviceId?: string | null };
			if (mine !== attempt) return;
			sessionId = id;
			peerName = host.hostName || 'Host';
			peerDeviceId = host.hostDeviceId ?? '';
			myName = guestName;
			lsSet('share-name', guestName);

			transition('guest-answering');
			const conn = mkPc();
			const offer = await createOffer(conn, findPeer(peerDeviceId)?.secret);
			if (mine !== attempt) return;

			const put = await api(id, '', 'PUT', {
				offer,
				peerName: guestName,
				deviceId: myDeviceId || undefined,
			});
			if (!put.ok) throw await errorOf(put, 'Failed to join');
			const { key } = (await put.json()) as { key: string };
			if (mine !== attempt) {
				void api(id, key, 'DELETE').catch(() => null);
				return;
			}
			sessionKey = key;
			transition('guest-waiting');
			pollGuest(conn);
		} catch (e) {
			if (mine === attempt) fail(e);
		}
	}

	async function approveGuest(remember = false) {
		const request = joinRequest;
		if (!request) return;
		console.log(`[Share] approveGuest name="${approvalPeerName}" remember=${remember}`);
		const mine = attempt;
		stopPoll();
		peerName = approvalPeerName;
		transition('connecting');
		try {
			const offer = parseHandshake(request.offer);
			if (!offer) throw new Error('Invalid request from the guest');
			const peer = findPeer(peerDeviceId);
			if (remember && isKnownPeer && peer) savePeer({ ...peer, autoApprove: true });
			newSecret = remember && !isKnownPeer && peerDeviceId ? createSecret() : '';

			const answer = await createAnswer(mkPc(), offer, isKnownPeer ? peer?.secret : undefined);
			if (mine !== attempt) return;

			const res = await api(sessionId, sessionKey, 'PATCH', {
				requestId: request.id,
				approved: true,
				answer,
			});
			if (mine !== attempt) return;
			if (res.status === 409) {
				// The guest left in the meantime. The link is still good for the next one.
				closeConnection();
				transition('waiting');
				pollHost();
			} else if (!res.ok) {
				throw await errorOf(res, 'Failed to approve');
			}
		} catch (e) {
			if (mine === attempt) fail(e);
		}
	}

	async function denyGuest() {
		const request = joinRequest;
		if (!request) return;
		console.log(`[Share] denyGuest name="${approvalPeerName}"`);
		const mine = attempt;
		stopPoll();
		await api(sessionId, sessionKey, 'PATCH', { requestId: request.id, denied: true }).catch(
			() => null
		);
		if (mine !== attempt) return;
		joinRequest = null;
		transition('waiting');
		pollHost();
	}

	async function declineInvite() {
		await api(sessionId, '', 'PUT', { decline: true, deviceId: myDeviceId }).catch(() => null);
		reset();
	}

	// ── Recovery ───────────────────────────────────────────────────

	/**
	 * Connects again after an outage, without asking. The two meet on the server under a random name
	 * that only they know, and sign the new handshake with a secret of this connection.
	 */
	async function recover() {
		const { room, secret } = resume!;
		transition('recovering');
		isReconnecting = false;
		stopPoll();
		closeConnection();
		const ac = new AbortController();
		pollAbort = ac;
		// Ends when the channel opens, when the time is up, or when the person stops.
		await pollLoop(
			ac.signal,
			async () => {
				try {
					if (role === 'host') await recoverAsHost(room, secret, ac.signal);
					else await recoverAsGuest(room, secret, ac.signal);
				} finally {
					if (!ac.signal.aborted) endSession();
				}
				return 'continue';
			},
			2000
		);
	}

	/** Remembers the session of this attempt, or ends it when the recovery stopped meanwhile. */
	function useSession(id: string, key: string, signal: AbortSignal) {
		if (signal.aborted) void api(id, key, 'DELETE').catch(() => null);
		else [sessionId, sessionKey] = [id, key];
	}

	async function recoverAsHost(room: string, secret: string, signal: AbortSignal) {
		const created = await fetch('/api/share', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ hostName: myName, targetDeviceId: room }),
		});
		if (!created.ok) return;
		const { id, key } = (await created.json()) as { id: string; key: string };
		useSession(id, key, signal);

		let request: JoinRequest | null = null;
		await pollLoop(
			signal,
			async () => {
				const res = await api(id, key);
				if (res.status === 404) return 'done';
				if (res.ok) request = ((await res.json()) as { request: JoinRequest | null }).request;
				return request ? 'done' : 'continue';
			},
			2000
		);
		if (!request || signal.aborted) return;
		const { id: requestId, offer: raw } = request as JoinRequest;
		const offer = parseHandshake(raw);
		if (!offer || !(await checkProof(secret, offer.proof, 'guest', id, offer.sdp))) return;
		if (signal.aborted) return;

		const conn = mkPc();
		const answer = await createAnswer(conn, offer, secret);
		if (signal.aborted) return;
		const res = await api(id, key, 'PATCH', { requestId, approved: true, answer });
		if (res.ok) await untilOpen(conn, signal);
	}

	async function recoverAsGuest(room: string, secret: string, signal: AbortSignal) {
		const res = await fetch(`/api/share/pending?for=${room}`);
		if (!res.ok || signal.aborted) return;
		const { invite } = (await res.json()) as { invite: { id: string } | null };
		if (!invite) return;
		const { id } = invite;

		sessionId = id; // part of what we sign
		const conn = mkPc();
		const offer = await createOffer(conn, secret);
		if (signal.aborted) return;
		const put = await api(id, '', 'PUT', { offer, peerName: myName, deviceId: room });
		if (!put.ok) return;
		const { key } = (await put.json()) as { key: string };
		useSession(id, key, signal);

		const deadline = Date.now() + RECOVERY_STEP_MS;
		let answer: ReturnType<typeof parseHandshake> = null;
		await pollLoop(
			signal,
			async () => {
				if (Date.now() > deadline) return 'done';
				const res = await api(id, key);
				if (res.status === 404 || res.status === 403) return 'done';
				if (!res.ok) return 'continue';
				const data = (await res.json()) as { approved?: boolean; answer?: string };
				if (!data.approved) return 'continue';
				answer = parseHandshake(data.answer);
				return 'done';
			},
			2000
		);
		if (!answer || signal.aborted) return;
		const { type, sdp, proof } = answer as z.infer<typeof HandshakeSchema>;
		if (!(await checkProof(secret, proof, 'host', id, sdp)) || signal.aborted) return;
		await conn.setRemoteDescription({ type, sdp });
		await untilOpen(conn, signal);
	}

	/** Waits for the channel. When it opens, the signal is aborted. */
	async function untilOpen(conn: RTCPeerConnection, signal: AbortSignal) {
		const deadline = Date.now() + RECOVERY_STEP_MS;
		await pollLoop(
			signal,
			async () =>
				conn.connectionState === 'failed' || Date.now() > deadline ? 'done' : 'continue',
			500
		);
	}

	/** The person does not want to wait for the other side any longer. */
	function stopRecovery() {
		if (phase === 'recovering') fail('Connection lost');
	}

	// ── Messaging ──────────────────────────────────────────────────

	function sendText(content: string, secret: boolean) {
		if (phase !== 'connected' && phase !== 'recovering') return;
		const id = nanoid(8);
		const message = JSON.stringify({ type: 'text', id, content, secret });
		// Kept until the other side has it. After an outage it is sent again.
		unconfirmed.set(id, message);
		if (dc?.readyState === 'open') dc.send(message);
		chat.push({ kind: 'text', id, content, secret, dir: 'out', ts: new Date() });
	}

	async function sendFiles(files: File[]) {
		const ch = dc;
		if (!ch || phase !== 'connected') return;
		const CHUNK = 64 * 1024;
		for (const file of files) {
			const id = nanoid(8);
			const totalChunks = Math.ceil(file.size / CHUNK) || 1;
			const mimeType = file.type || 'application/octet-stream';
			const entry = $state<MsgFile>({
				kind: 'file',
				id,
				name: file.name,
				size: file.size,
				mimeType,
				dir: 'out',
				ts: new Date(),
				progress: 0,
			});
			chat.push(entry);
			if (ch.readyState !== 'open') {
				entry.progress = -1;
				continue;
			}
			unconfirmed.set(id, entry);
			ch.send(
				JSON.stringify({ type: 'file-start', id, name: file.name, size: file.size, mimeType, totalChunks })
			);
			for (let i = 0; i < totalChunks; i++) {
				if (ch.readyState !== 'open') break;
				const buf = await file.slice(i * CHUNK, (i + 1) * CHUNK).arrayBuffer();
				const data = binaryToBase64(new Uint8Array(buf));
				await waitForBuffer(ch);
				if (ch.readyState !== 'open') break;
				ch.send(JSON.stringify({ type: 'file-chunk', id, index: i, total: totalChunks, data }));
				entry.progress = (i + 1) / totalChunks;
			}
			if (ch.readyState !== 'open') {
				entry.progress = -1;
				continue;
			}
			ch.send(JSON.stringify({ type: 'file-end', id }));
			entry.blobUrl = URL.createObjectURL(file);
			if (mimeType.startsWith('text/') || mimeType === 'application/json') {
				entry.textPreview = (await file.slice(0, 1024 * 4).text())
					.split('\n')
					.slice(0, 12)
					.join('\n');
			}
		}
	}

	// ── Error / reset ──────────────────────────────────────────────

	function fail(e: unknown) {
		attempt++;
		stopPoll();
		endSession();
		// Closed right away, so a late 'failed' event cannot restart anything.
		closeConnection();
		isReconnecting = false;
		for (const entry of chat) if (unconfirmed.has(entry.id) && entry.kind === 'text') entry.isUnconfirmed = true;
		unconfirmed.clear();
		errorMsg = String(e);
		console.error('[Share] fail:', e);
		if (phase !== 'error') transition('error');
	}

	/** The person cancels or starts over. */
	function reset() {
		console.log('[Share] reset (was phase=' + phase + ' session=' + sessionId + ')');
		attempt++;
		sayBye();
		endSession();
		unconfirmed.clear();
		role = null;
		joinRequest = null;
		newSecret = '';
		peerDeviceId = '';
		isKnownPeer = false;
		closeConnection();
		stopPoll();
		revokeBlobUrls();
		chat = [];
		sessionId = '';
		shareUrl = '';
		directedTo = '';
		guestJoinSessionId = '';
		inFlight.clear();
		isReconnecting = false;
		if (typeof history !== 'undefined' && window.location.search) {
			history.replaceState({}, '', window.location.pathname);
		}
		// Explicit reset bypasses transition guard — any phase → idle is valid on reset
		phase = 'idle';
		startLimit();
		startPendingPollFn();
	}

	// ── Lifecycle ──────────────────────────────────────────────────

	function init() {
		let storedId = lsGet('share-device-id');
		if (!storedId || storedId.length < 10) {
			storedId = nanoid();
			lsSet('share-device-id', storedId);
		}
		myDeviceId = storedId;
		myName = lsGet('share-name') ?? '';
		try {
			const raw = lsGet('share-trusted');
			trustedPeers = raw ? (JSON.parse(raw) as TrustedPeer[]) : [];
		} catch {
			trustedPeers = [];
		}
	}

	function revokeBlobUrls() {
		chat.forEach((c) => {
			if (c.kind === 'file' && c.blobUrl) URL.revokeObjectURL(c.blobUrl);
		});
	}

	function destroy() {
		stopPoll();
		stopPendingPoll();
		endSession();
		clearTimeout(limitTimer);
		attempt++;
		sayBye();
		closeConnection();
		revokeBlobUrls();
	}

	/** Called from +page.svelte's $effect when ?s= param is detected in the URL. */
	function handleUrlJoin(s: string) {
		if (!s || phase !== 'idle' || !myDeviceId) return;
		guestJoinSessionId = s;
		if (myName) void joinSession(s, myName);
		else transition('guest-setup');
	}

	/** Called when the guest-setup form is submitted (name entered, join clicked). */
	function startGuestSession(name: string) {
		const id = guestJoinSessionId;
		if (!id) {
			fail(new Error('Session ID not found'));
			return;
		}
		void joinSession(id, name.trim() || 'Guest');
	}

	// ── Public interface ───────────────────────────────────────────

	return {
		get phase() {
			return phase;
		},
		get isReconnecting() {
			return isReconnecting || phase === 'recovering';
		},
		get myName() {
			return myName;
		},
		get myDeviceId() {
			return myDeviceId;
		},
		get peerName() {
			return peerName;
		},
		get sessionId() {
			return sessionId;
		},
		get shareUrl() {
			return shareUrl;
		},
		get errorMsg() {
			return errorMsg;
		},
		get approvalPeerName() {
			return approvalPeerName;
		},
		get isKnownPeer() {
			return isKnownPeer;
		},
		get trustedPeers() {
			return trustedPeers;
		},
		get chat() {
			return chat;
		},
		get directedTo() {
			return directedTo;
		},
		get nearbySessions() {
			return nearbySessions;
		},
		init,
		destroy,
		handleUrlJoin,
		startPendingPoll: startPendingPollFn,
		startSession,
		startGuestSession,
		joinSession,
		approveGuest,
		denyGuest,
		declineInvite,
		sendText,
		sendFiles,
		stopRecovery,
		sayBye,
		reset,
		removeTrusted: removeTrustedById,
	};
}
