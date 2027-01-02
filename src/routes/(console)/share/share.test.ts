import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
	VALID_TRANSITIONS,
	isValidTransition,
	packFrame,
	unpackFrame,
	waitForBuffer,
	pollLoop,
	AnyMsg,
	MsgTextSchema,
	MsgFileSchema,
} from './share.svelte.ts';

// ─────────────────────────────────────────────────────────────────
// Message parsing
// ─────────────────────────────────────────────────────────────────

describe('message parsing', () => {
	it('accepts a valid text message', () => {
		const result = MsgTextSchema.safeParse({ type: 'text', content: 'hello' });
		expect(result.success).toBe(true);
	});

	it('accepts a text message with secret flag', () => {
		const result = MsgTextSchema.safeParse({ type: 'text', content: 'hi', secret: true });
		expect(result.success).toBe(true);
		if (result.success) expect(result.data.secret).toBe(true);
	});

	it('rejects text message missing content', () => {
		expect(MsgTextSchema.safeParse({ type: 'text' }).success).toBe(false);
	});

	it('accepts a file, and only with an id that fits in a frame', () => {
		const msg = { type: 'file', id: 'abcd1234', name: 'file.txt', size: 1024, mimeType: 'text/plain' };
		expect(MsgFileSchema.safeParse(msg).success).toBe(true);
		expect(MsgFileSchema.safeParse({ ...msg, id: 'abc' }).success).toBe(false);
		expect(MsgFileSchema.safeParse({ type: 'file', id: 'abcd1234' }).success).toBe(false);
	});

	it('AnyMsg discriminated union selects correct schema', () => {
		expect(AnyMsg.safeParse({ type: 'text', content: 'hi' }).success).toBe(true);
		expect(AnyMsg.safeParse({ type: 'file-sent', id: 'x' }).success).toBe(true);
	});

	it('AnyMsg rejects unknown type', () => {
		expect(AnyMsg.safeParse({ type: 'unknown', data: 'x' }).success).toBe(false);
	});
});

describe('file frames', () => {
	it('carry the id and the bytes', () => {
		const bytes = new Uint8Array([1, 2, 3, 255, 0, 128]);
		const { id, bytes: unpacked } = unpackFrame(packFrame('abc_-123', bytes).buffer);
		expect(id).toBe('abc_-123');
		expect([...unpacked]).toEqual([...bytes]);
	});

	it('a frame that is too short does not throw', () => {
		expect(unpackFrame(new ArrayBuffer(3)).bytes).toHaveLength(0);
	});
});

// ─────────────────────────────────────────────────────────────────
// State machine transition guard
// ─────────────────────────────────────────────────────────────────

describe('isValidTransition', () => {
	it('allows documented transitions', () => {
		expect(isValidTransition('idle', 'offering')).toBe(true);
		expect(isValidTransition('waiting', 'approving')).toBe(true);
		expect(isValidTransition('connected', 'error')).toBe(true);
		expect(isValidTransition('error', 'idle')).toBe(true);
		expect(isValidTransition('denied', 'idle')).toBe(true);
	});

	it('blocks undocumented transitions', () => {
		expect(isValidTransition('idle', 'connected')).toBe(false);
		expect(isValidTransition('connected', 'waiting')).toBe(false);
		expect(isValidTransition('offering', 'guest-waiting')).toBe(false);
	});

	it('blocks self-transitions that are not in the table', () => {
		// A double 'connected' assignment should be a no-op
		expect(isValidTransition('connected', 'connected')).toBe(false);
	});

	it('all states are covered in VALID_TRANSITIONS', () => {
		const allStates = [
			'idle', 'offering', 'waiting', 'approving', 'guest-setup',
			'guest-init', 'guest-answering', 'guest-waiting', 'guest-invited',
			'connecting', 'connected', 'recovering', 'denied', 'error',
		];
		for (const s of allStates) {
			expect(VALID_TRANSITIONS[s as keyof typeof VALID_TRANSITIONS]).toBeDefined();
		}
	});
});

// ─────────────────────────────────────────────────────────────────
// waitForBuffer — absolute timeout
// ─────────────────────────────────────────────────────────────────

describe('waitForBuffer', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	const channel = (bufferedAmount: number, readyState = 'open') =>
		Object.assign(new EventTarget(), { readyState, bufferedAmount, bufferedAmountLowThreshold: 0 });
	const MB = 1024 * 1024;
	function wait(dc: ReturnType<typeof channel>) {
		const state = { done: false };
		void waitForBuffer(dc as unknown as RTCDataChannel).then(() => (state.done = true));
		return state;
	}

	it('does not wait when there is room', async () => {
		const state = wait(channel(0));
		await vi.advanceTimersByTimeAsync(0);
		expect(state.done).toBe(true);
	});

	it('goes on as soon as the browser says that the buffer is low', async () => {
		const dc = channel(5 * MB);
		const state = wait(dc);
		dc.bufferedAmount = dc.bufferedAmountLowThreshold;
		dc.dispatchEvent(new Event('bufferedamountlow'));
		await vi.advanceTimersByTimeAsync(0);
		expect(state.done).toBe(true);
	});

	it('keeps waiting on a slow connection, until the channel closes', async () => {
		const dc = channel(5 * MB);
		const state = wait(dc);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(state.done).toBe(false);
		dc.readyState = 'closed';
		await vi.advanceTimersByTimeAsync(200);
		expect(state.done).toBe(true);
	});
});

// ─────────────────────────────────────────────────────────────────
// pollLoop — non-overlapping, abort-aware
// ─────────────────────────────────────────────────────────────────

describe('pollLoop', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it('returns "done" when tick resolves done', async () => {
		const ac = new AbortController();
		const tick = vi.fn().mockResolvedValue('done');
		const p = pollLoop(ac.signal, tick, 100);
		await vi.runAllTimersAsync();
		expect(await p).toBe('done');
		expect(tick).toHaveBeenCalledTimes(1);
	});

	it('returns "aborted" when signal is aborted before first tick', async () => {
		const ac = new AbortController();
		ac.abort();
		const tick = vi.fn().mockResolvedValue('continue');
		expect(await pollLoop(ac.signal, tick, 100)).toBe('aborted');
		expect(tick).not.toHaveBeenCalled();
	});

	it('returns "aborted" when signal is aborted between ticks', async () => {
		const ac = new AbortController();
		let calls = 0;
		const tick = vi.fn().mockImplementation(async () => {
			calls++;
			if (calls === 2) ac.abort();
			return 'continue' as const;
		});
		const p = pollLoop(ac.signal, tick, 100);
		await vi.advanceTimersByTimeAsync(500);
		expect(await p).toBe('aborted');
		expect(tick).toHaveBeenCalledTimes(2);
	});

	it('does not overlap ticks — next tick waits for previous to finish', async () => {
		const ac = new AbortController();
		let concurrent = 0;
		let maxConcurrent = 0;
		const tick = vi.fn().mockImplementation(async () => {
			concurrent++;
			maxConcurrent = Math.max(maxConcurrent, concurrent);
			await new Promise<void>((r) => setTimeout(r, 150)); // tick takes longer than interval
			concurrent--;
			return 'continue' as const;
		});
		const p = pollLoop(ac.signal, tick, 100);
		await vi.advanceTimersByTimeAsync(1000);
		ac.abort();
		await vi.advanceTimersByTimeAsync(300);
		await p;
		expect(tick.mock.calls.length).toBeGreaterThan(2);
		expect(maxConcurrent).toBe(1); // never more than 1 tick running at once
	});

	it('handles tick errors gracefully (treats as continue)', async () => {
		const ac = new AbortController();
		let calls = 0;
		const tick = vi.fn().mockImplementation(async () => {
			calls++;
			if (calls === 1) throw new Error('fetch failed');
			return 'done' as const;
		});
		const p = pollLoop(ac.signal, tick, 100);
		await vi.runAllTimersAsync();
		expect(await p).toBe('done');
		expect(tick).toHaveBeenCalledTimes(2);
	});
});
