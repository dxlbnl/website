/**
 * Two share pages in one test, with a small server and mocked WebRTC between them.
 * Time is faked, so nothing waits for real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHARE_KEY_HEADER, SHARE_SESSION_TTL_MS } from '#lib/share.ts';
import { createShare, TIME_LIMITS } from './share.svelte.ts';
import type { MsgFile, TrustedPeer } from './types.ts';

const realImmediate = setImmediate;

// ── WebRTC ───────────────────────────────────────────────────────

class MockChannel {
	readyState = 'connecting';
	bufferedAmount = 0;
	onopen: (() => void) | null = null;
	onclose: (() => void) | null = null;
	onerror: ((e: unknown) => void) | null = null;
	onmessage: ((e: { data: string }) => void) | null = null;
	other: MockChannel | null = null;
	send(data: string) {
		const other = this.other;
		queueMicrotask(() => other?.onmessage?.({ data }));
	}
	open() {
		this.readyState = 'open';
		this.onopen?.();
	}
	close() {
		this.readyState = 'closed';
		this.onclose?.();
	}
}

/** False: the two devices cannot reach each other. */
let networkWorks = true;
let connections: MockConnection[] = [];

class MockConnection {
	iceGatheringState = 'complete';
	connectionState = 'new';
	localDescription: { type: string; sdp: string } | null = null;
	remoteSdp = '';
	closed = false;
	channel: MockChannel | null = null;
	onconnectionstatechange: (() => void) | null = null;
	ondatachannel: ((e: { channel: MockChannel }) => void) | null = null;
	sdp = `sdp-${connections.length}`;
	constructor() {
		connections.push(this);
	}
	createDataChannel() {
		return (this.channel = new MockChannel());
	}
	async createOffer() {
		return { type: 'offer', sdp: this.sdp };
	}
	async createAnswer() {
		return { type: 'answer', sdp: this.sdp };
	}
	async setLocalDescription(d: { type: string; sdp: string }) {
		this.localDescription = d;
	}
	async setRemoteDescription(d: { type: string; sdp: string }) {
		this.remoteSdp = d.sdp;
		const other = connections.find((c) => c.sdp === d.sdp);
		if (d.type !== 'answer' || !networkWorks || !other || other.closed) return;
		const theirs = (other.channel = new MockChannel());
		theirs.other = this.channel;
		this.channel!.other = theirs;
		theirs.readyState = 'open';
		other.ondatachannel?.({ channel: theirs });
		this.channel!.open();
	}
	setState(state: string) {
		this.connectionState = state;
		this.onconnectionstatechange?.();
	}
	addEventListener() {}
	close() {
		this.closed = true;
	}
}

// ── Server ───────────────────────────────────────────────────────

type Session = {
	hostName: string;
	hostDeviceId?: string;
	targetDeviceId?: string;
	offer: string;
	peerName?: string;
	deviceId?: string;
	answer?: string;
	approved: boolean;
	denied: boolean;
	created: number;
};
let sessions = new Map<string, Session>();
/** True: nobody can reach the server. */
let isOffline = false;
let pending: unknown = { invite: null, nearby: [] };
let sessionCount = 0;

async function server(url: string, init: RequestInit = {}) {
	const reply = (status: number, body: unknown) => ({
		ok: status < 400,
		status,
		json: async () => body
	});
	const body = init.body ? JSON.parse(init.body as string) : {};
	const method = init.method ?? 'GET';
	if (isOffline) throw new TypeError('Failed to fetch');
	if (url.startsWith('/api/share/pending')) {
		const target = url.split('for=')[1];
		const invited = [...sessions].reverse().find(([, s]) => s.targetDeviceId === target && !s.offer);
		return reply(200, invited ? { invite: { id: invited[0], ...invited[1] }, nearby: [] } : pending);
	}
	if (url === '/api/share') {
		const id = `s${++sessionCount}`;
		sessions.set(id, { ...body, offer: '', approved: false, denied: false, created: Date.now() });
		return reply(200, { id, key: `host-${id}` });
	}
	const id = url.split('/').pop()!;
	const s = sessions.get(id);
	if (!s || Date.now() - s.created > SHARE_SESSION_TTL_MS) return reply(404, {});
	const key = (init.headers as Record<string, string>)?.[SHARE_KEY_HEADER];
	const isHost = key === `host-${id}`;
	const isGuest = !!s.offer && key === `guest-${s.offer}`;
	if (key && !isHost && !isGuest) return reply(403, {});
	if (method === 'PUT') {
		if (body.decline) return reply(200, (s.denied = true));
		if (s.approved || (s.offer && !s.denied)) return reply(409, { message: 'Session busy' });
		Object.assign(s, body, { denied: false });
		return reply(200, { key: `guest-${s.offer}` });
	}
	if (method === 'PATCH') {
		if (!isHost) return reply(403, {});
		if (s.offer !== body.requestId) return reply(409, {});
		Object.assign(s, body);
		return reply(200, {});
	}
	if (method === 'DELETE') {
		if (isHost) sessions.delete(id);
		else if (!s.approved) s.offer = '';
		return reply(200, {});
	}
	if (isHost) {
		const isOpen = s.offer && !s.approved && !s.denied;
		return reply(200, {
			request: isOpen
				? { id: s.offer, offer: s.offer, peerName: s.peerName, deviceId: s.deviceId }
				: null,
			declined: s.denied && !s.offer
		});
	}
	if (isGuest) return reply(200, { approved: s.approved, denied: s.denied, answer: s.answer });
	return reply(200, { hostName: s.hostName, hostDeviceId: s.hostDeviceId });
}

// ── Helpers ──────────────────────────────────────────────────────

const ALICE = 'alice-device-0001';
const BOB = 'bob-device-00001';
let open: ReturnType<typeof createShare>[] = [];

function device(id: string, name: string, trusted: TrustedPeer[] = []) {
	const store = new Map([
		['share-device-id', id],
		['share-name', name],
		['share-trusted', JSON.stringify(trusted)]
	]);
	vi.stubGlobal('localStorage', {
		getItem: (k: string) => store.get(k) ?? null,
		setItem: (k: string, v: string) => store.set(k, v)
	});
	const share = createShare();
	share.init();
	open.push(share);
	return share;
}

/** Work of the crypto library that is still running: it takes real time, also with a faked clock. */
let busy = 0;
function countCrypto() {
	busy = 0;
	for (const name of ['importKey', 'sign', 'verify'] as const) {
		const original = crypto.subtle[name].bind(crypto.subtle) as (...args: unknown[]) => Promise<unknown>;
		vi.spyOn(crypto.subtle, name).mockImplementation((async (...args: unknown[]) => {
			busy++;
			try {
				return await original(...args);
			} finally {
				busy--;
			}
		}) as never);
	}
}

/** Lets everything that can run now finish. */
async function settle() {
	for (let quiet = 0; quiet < 3; quiet = busy ? 0 : quiet + 1) {
		await vi.advanceTimersByTimeAsync(0);
		await new Promise((r) => realImmediate(r));
	}
}
async function pass(ms = 0) {
	await settle();
	await vi.advanceTimersByTimeAsync(ms);
	await settle();
}
const POLL = 2100;
/** For a longer time with crypto in it: that needs real time in between. */
async function wait(ms: number) {
	for (let t = 0; t < ms; t += 500) await pass(500);
}

async function ask(host: ReturnType<typeof device>, guest: ReturnType<typeof device>) {
	await host.startSession(host.myName);
	await guest.joinSession(host.sessionId, guest.myName);
	await pass(POLL);
}

async function connect(
	host: ReturnType<typeof device>,
	guest: ReturnType<typeof device>,
	remember = false
) {
	await ask(host, guest);
	if (host.phase === 'approving') await host.approveGuest(remember);
	await pass(POLL);
	expect([host.phase, guest.phase]).toEqual(['connected', 'connected']);
}

beforeEach(() => {
	vi.useFakeTimers();
	countCrypto();
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'error').mockImplementation(() => {});
	vi.stubGlobal('RTCPeerConnection', MockConnection);
	vi.stubGlobal('fetch', vi.fn(server));
	vi.stubGlobal('window', { location: { origin: 'https://test.local', search: '' } });
	vi.stubGlobal('history', { replaceState: vi.fn() });
	URL.createObjectURL = vi.fn(() => 'blob:mock');
	URL.revokeObjectURL = vi.fn();
	sessions = new Map();
	connections = [];
	open = [];
	networkWorks = true;
	isOffline = false;
	pending = { invite: null, nearby: [] };
});

afterEach(() => {
	open.forEach((s) => s.destroy());
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

// ── Tests ────────────────────────────────────────────────────────

describe('connecting', () => {
	it('asks the host, connects, and then removes the session from the server', async () => {
		const host = device(ALICE, 'Alice');
		const guest = device(BOB, 'Bob');
		await ask(host, guest);
		expect(host.phase).toBe('approving');
		expect(host.approvalPeerName).toBe('Bob');
		expect(guest.phase).toBe('guest-waiting');
		expect(connections).toHaveLength(1); // nothing of the host before the approval

		await host.approveGuest();
		await pass(POLL);
		expect([host.phase, guest.phase]).toEqual(['connected', 'connected']);
		expect([host.peerName, guest.peerName]).toEqual(['Bob', 'Alice']);
		expect(sessions.size).toBe(0);
		expect([host.trustedPeers, guest.trustedPeers]).toEqual([[], []]);
	});

	it('denied: the guest hears it, and the host waits for the next one', async () => {
		const host = device(ALICE, 'Alice');
		const guest = device(BOB, 'Bob');
		await ask(host, guest);
		await host.denyGuest();
		await pass(POLL);
		expect([host.phase, guest.phase]).toEqual(['waiting', 'denied']);

		const carol = device('carol-device-001', 'Carol');
		await carol.joinSession(host.sessionId, 'Carol');
		await pass(POLL);
		expect(host.approvalPeerName).toBe('Carol');
	});

	it('a second guest cannot push out the first', async () => {
		const host = device(ALICE, 'Alice');
		await ask(host, device(BOB, 'Bob'));
		const carol = device('carol-device-001', 'Carol');
		await carol.joinSession(host.sessionId, 'Carol');
		expect(carol.phase).toBe('error');
		expect(host.approvalPeerName).toBe('Bob');
	});

	it('the question goes away when the guest leaves', async () => {
		const host = device(ALICE, 'Alice');
		const guest = device(BOB, 'Bob');
		await ask(host, guest);
		guest.reset();
		await pass(POLL);
		expect(host.phase).toBe('waiting');
	});

	it('approving a guest that just left goes back to waiting', async () => {
		const host = device(ALICE, 'Alice');
		const guest = device(BOB, 'Bob');
		await ask(host, guest);
		guest.reset();
		await host.approveGuest();
		await pass();
		expect(host.phase).toBe('waiting');
	});
});

describe('known devices', () => {
	it('a remembered device comes in without asking', async () => {
		const host = device(ALICE, 'Alice');
		const guest = device(BOB, 'Bob');
		await connect(host, guest, true);
		expect(host.trustedPeers[0].secret).toBe(guest.trustedPeers[0].secret);

		host.reset();
		guest.reset();
		await ask(host, guest);
		await pass(POLL);
		expect([host.phase, guest.phase]).toEqual(['connected', 'connected']);
		expect([host.isKnownPeer, guest.isKnownPeer]).toEqual([true, true]);
	});

	it('remembering works one way: the other side still asks, and can then remember too', async () => {
		const alice = device(ALICE, 'Alice');
		const bob = device(BOB, 'Bob');
		await connect(alice, bob, true);
		alice.reset();
		bob.reset();
		await ask(bob, alice);
		expect([bob.phase, bob.isKnownPeer]).toEqual(['approving', true]);

		await bob.approveGuest(true);
		await pass(POLL);
		expect(bob.trustedPeers[0].autoApprove).toBe(true);
		expect(bob.trustedPeers[0].secret).toBe(alice.trustedPeers[0].secret);
	});

	it('the id of a remembered device alone is not enough', async () => {
		const host = device(ALICE, 'Alice');
		await connect(host, device(BOB, 'Bob'), true);
		host.reset();
		await ask(host, device(BOB, 'Bob'));
		expect([host.phase, host.isKnownPeer]).toEqual(['approving', false]);
	});

	it('a guest refuses a host that only claims to be a known device', async () => {
		const guest = device(BOB, 'Bob');
		await connect(device(ALICE, 'Alice'), guest, true);
		guest.reset();
		const other = device(ALICE, 'Alice');
		await ask(other, guest);
		await other.approveGuest();
		await pass(POLL);
		expect(guest.phase).toBe('error');
		expect(guest.errorMsg).toContain('Could not confirm');
	});

	it('a device saved before secrets existed is asked about', async () => {
		const host = device(ALICE, 'Alice', [{ id: BOB, name: 'Bob' }]);
		await ask(host, device(BOB, 'Bob'));
		expect(host.phase).toBe('approving');
	});
});

describe('inviting one device', () => {
	it('says so when it declines', async () => {
		const host = device(ALICE, 'Alice', [{ id: BOB, name: 'Bob' }]);
		const guest = device(BOB, 'Bob', [{ id: ALICE, name: 'Alice' }]);
		await host.startSession('Alice', BOB);
		pending = { invite: { id: host.sessionId, hostName: 'Alice', hostDeviceId: ALICE }, nearby: [] };
		guest.startPendingPoll();
		await pass();
		expect(guest.phase).toBe('guest-invited');

		pending = { invite: null, nearby: [] };
		await guest.declineInvite();
		await pass(POLL);
		expect(host.errorMsg).toBe('Bob declined');
	});

	it('says so when it does not respond', async () => {
		const host = device(ALICE, 'Alice', [{ id: BOB, name: 'Bob' }]);
		await host.startSession('Alice', BOB);
		await pass(SHARE_SESSION_TTL_MS + POLL);
		expect(host.errorMsg).toBe('Bob did not respond');
	});

	it('shows no invite of a device it does not know', async () => {
		const guest = device(BOB, 'Bob');
		pending = { invite: { id: 's9', hostName: 'X', hostDeviceId: 'unknown-dev-01' }, nearby: [] };
		guest.startPendingPoll();
		await pass(3100);
		expect(guest.phase).toBe('idle');
	});
});

describe('time', () => {
	it('every step that waits has a limit', () => {
		expect(Object.keys(TIME_LIMITS).sort()).toEqual(
			['approving', 'connecting', 'guest-answering', 'guest-init', 'guest-waiting', 'offering', 'recovering', 'waiting']
		);
	});

	it('a link stays the same while it is valid, and is then renewed', async () => {
		const host = device(ALICE, 'Alice');
		await host.startSession('Alice');
		const first = host.sessionId;
		await pass(SHARE_SESSION_TTL_MS - 5000);
		expect(host.sessionId).toBe(first);
		await pass(10_000);
		expect(host.sessionId).not.toBe(first);
		expect(host.phase).toBe('waiting');
	});

	it('nobody keeps waiting when the host does not decide', async () => {
		const host = device(ALICE, 'Alice');
		const guest = device(BOB, 'Bob');
		await ask(host, guest);
		await pass(SHARE_SESSION_TTL_MS + POLL);
		expect(guest.errorMsg).toBe('Host did not approve in time');
		expect(host.phase).not.toBe('approving');
	});

	it('both sides say so when they cannot reach each other', async () => {
		networkWorks = false;
		const host = device(ALICE, 'Alice');
		const guest = device(BOB, 'Bob');
		await ask(host, guest);
		await host.approveGuest();
		await pass(POLL);
		expect([host.phase, guest.phase]).toEqual(['connecting', 'connecting']);
		await pass(TIME_LIMITS.connecting!.ms);
		expect([host.errorMsg, guest.errorMsg]).toEqual(['Could not connect', 'Could not connect']);
		expect(sessions.size).toBe(0);
	});

	it('cancel while the session is being created ends it for good', async () => {
		const host = device(ALICE, 'Alice');
		const starting = host.startSession('Alice');
		host.reset();
		await starting;
		await pass(SHARE_SESSION_TTL_MS + POLL);
		expect(host.phase).toBe('idle');
		expect(sessions.size).toBe(0);
	});

	it('a guest that arrives after cancel finds nothing', async () => {
		const host = device(ALICE, 'Alice');
		await host.startSession('Alice');
		const id = host.sessionId;
		host.reset();
		await pass();
		const guest = device(BOB, 'Bob');
		await guest.joinSession(id, 'Bob');
		expect(guest.errorMsg).toContain('not found');
	});
});

describe('connected', () => {
	async function connected() {
		const host = device(ALICE, 'Alice');
		const guest = device(BOB, 'Bob');
		await connect(host, guest);
		const [theirs, ours] = connections;
		return { host, guest, channel: ours.channel!, peerChannel: theirs.channel!, pc: ours };
	}
	const file = (share: ReturnType<typeof device>) => share.chat.find((c): c is MsgFile => c.kind === 'file');
	const start = { type: 'file-start', id: 'f1', name: 'a.bin', size: 3, mimeType: 'x/y', totalChunks: 3 };

	it('sends text both ways', async () => {
		const { host, guest } = await connected();
		host.sendText('hello', false);
		guest.sendText('psst', true);
		await pass();
		expect(guest.chat).toMatchObject([{ content: 'psst', dir: 'out' }, { content: 'hello', dir: 'in' }]);
		expect(host.chat[1]).toMatchObject({ content: 'psst', secret: true, dir: 'in' });
	});

	it('assembles chunks in their order', async () => {
		const { host, peerChannel } = await connected();
		peerChannel.send(JSON.stringify(start));
		for (const [index, byte] of [[2, 'C'], [0, 'A'], [1, 'B']] as const) {
			peerChannel.send(JSON.stringify({ type: 'file-chunk', id: 'f1', index, data: btoa(byte) }));
		}
		peerChannel.send(JSON.stringify({ type: 'file-end', id: 'f1' }));
		await pass();
		expect(file(host)?.progress).toBe(1);
		const blob = vi.mocked(URL.createObjectURL).mock.calls[0][0] as Blob;
		expect(await blob.text()).toBe('ABC');
	});

	it('keeps the chat after the connection is lost, and marks an unfinished file', async () => {
		const { host, peerChannel, pc } = await connected();
		peerChannel.send(JSON.stringify(start));
		await pass();
		pc.setState('failed');
		host.stopRecovery();
		expect([host.phase, host.errorMsg]).toEqual(['error', 'Connection lost']);
		expect(file(host)?.progress).toBe(-1);
	});

	it('says so when the other side leaves', async () => {
		const { host, guest } = await connected();
		guest.sayBye();
		await pass();
		expect([host.phase, host.errorMsg]).toEqual(['error', 'Bob has left']);
	});

	it('shows a short interruption and its end', async () => {
		const { host, pc } = await connected();
		pc.setState('disconnected');
		expect(host.isReconnecting).toBe(true);
		pc.setState('connected');
		expect([host.isReconnecting, host.phase]).toEqual([false, 'connected']);
	});

	describe('after an outage', () => {
		/** Both sides see the connection fail. Nothing in flight arrives any more. */
		function breakConnection() {
			for (const c of connections.filter((c) => !c.closed)) {
				if (c.channel) c.channel.other = null;
				c.setState('failed');
			}
		}

		it('connects again without asking, and keeps the chat', async () => {
			const { host, guest } = await connected();
			host.sendText('before', false);
			await pass();
			breakConnection();
			expect([host.phase, host.isReconnecting]).toEqual(['recovering', true]);
			await wait(8_000);
			expect([host.phase, guest.phase]).toEqual(['connected', 'connected']);
			guest.sendText('after', false);
			await pass();
			expect(host.chat).toMatchObject([{ content: 'before' }, { content: 'after' }]);
			expect(sessions.size).toBe(0);
		});

		it('keeps trying while the network is down, and can do it more than once', async () => {
			const { host, guest } = await connected();
			for (let round = 0; round < 2; round++) {
				isOffline = true;
				networkWorks = false;
				breakConnection();
				await wait(60_000);
				isOffline = false; // the server is back first
				await wait(60_000);
				expect([host.phase, guest.phase]).toEqual(['recovering', 'recovering']);
				networkWorks = true;
				await wait(70_000);
				expect([host.phase, guest.phase]).toEqual(['connected', 'connected']);
			}
		});

		it('works when one side notices it first', async () => {
			const { host, guest, pc, channel } = await connected();
			pc.setState('failed');
			await wait(20_000);
			expect([host.phase, guest.phase]).toContain('connected');
			for (const c of connections) if (!c.closed && c.channel) c.channel.close();
			channel.close();
			await wait(20_000);
			expect([host.phase, guest.phase]).toEqual(['connected', 'connected']);
		});

		it('delivers each text once, also one that was lost or typed during the outage', async () => {
			const { host, guest, channel, peerChannel } = await connected();
			host.sendText('arrives', false);
			await pass();
			channel.other = null;
			peerChannel.other = null;
			host.sendText('lost', false);
			guest.sendText('lost too', false);
			breakConnection();
			guest.sendText('typed meanwhile', false);
			await wait(20_000);
			expect([host.phase, guest.phase]).toEqual(['connected', 'connected']);
			const incoming = (s: typeof host) => s.chat.flatMap((c) => c.kind === 'text' && c.dir === 'in' ? c.content : []);
			expect(incoming(guest)).toEqual(['arrives', 'lost']);
			expect(incoming(host)).toEqual(['lost too', 'typed meanwhile']);
		});

		it('does not show a text twice when only its confirmation was lost', async () => {
			const { host, guest, channel } = await connected();
			channel.other = null; // one direction is gone
			host.sendText('one', false);
			guest.sendText('two', false);
			await pass();
			breakConnection();
			await wait(20_000);
			expect(host.chat.filter((c) => c.kind === 'text' && c.content === 'two')).toHaveLength(1);
			expect(guest.chat.filter((c) => c.kind === 'text' && c.content === 'one')).toHaveLength(1);
		});

		it('marks a sent file that was not confirmed', async () => {
			const { host, channel, peerChannel } = await connected();
			channel.other = null;
			peerChannel.other = null;
			await host.sendFiles([new File(['abc'], 'a.bin')]);
			expect(file(host)?.progress).toBe(1);
			breakConnection();
			expect(file(host)?.progress).toBe(-1);
		});

		it('lets nobody else in', async () => {
			const { host, guest } = await connected();
			guest.destroy();
			breakConnection();
			await pass();
			const [id, session] = [...sessions][0];
			const intruder = device('carol-device-001', 'Carol');
			await intruder.joinSession(id, 'Carol');
			expect(session.offer).not.toBe('');
			await pass(POLL);
			expect(host.phase).toBe('recovering');
			expect(intruder.phase).not.toBe('connected');
		});

		it('stops after the time limit, and says which texts may be lost', async () => {
			const { host, guest } = await connected();
			guest.destroy();
			breakConnection();
			host.sendText('hello?', false);
			await pass(TIME_LIMITS.recovering!.ms);
			expect([host.phase, host.errorMsg]).toEqual(['error', 'Connection lost']);
			expect(host.chat).toMatchObject([{ content: 'hello?', isUnconfirmed: true }]);
			expect(sessions.size).toBe(0);
		});

		it('stop ends it, and removes the session from the server', async () => {
			const { host } = await connected();
			breakConnection();
			await pass();
			host.stopRecovery();
			await pass(POLL);
			expect(host.phase).toBe('error');
			expect(sessions.size).toBe(0);
		});
	});

	it('a guest cannot make the host store a secret', async () => {
		const { host, peerChannel } = await connected();
		peerChannel.send(JSON.stringify({ type: 'pair', secret: 'A'.repeat(43) }));
		peerChannel.send(JSON.stringify({ type: 'paired' }));
		await pass();
		expect(host.trustedPeers).toEqual([]);
	});
});
