import { describe, expect, it, vi } from 'vitest';
import { AudioQueue, type AudioContextLike } from '../lib/audio';

interface FakeSource {
  buffer: { duration: number } | null;
  connect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  onended: (() => void) | null;
}

/** Each chunk is one byte: its value is the decoded duration in seconds. 0 fails to decode. */
function fakeContext(
  decode: (data: ArrayBuffer) => Promise<{ duration: number }> = async (data) => {
    const seconds = new Uint8Array(data)[0]!;
    if (seconds === 0) throw new Error('bad audio');
    return { duration: seconds };
  },
) {
  const sources: FakeSource[] = [];
  const raw = {
    currentTime: 0,
    destination: {},
    decodeAudioData: vi.fn(decode),
    createBufferSource: () => {
      const s: FakeSource = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
      sources.push(s);
      return s;
    },
  };
  return { ctx: raw as unknown as AudioContextLike, raw, sources };
}

const chunk = (seconds: number) => new Uint8Array([seconds]).buffer;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const events = () => ({ onFirstChunk: vi.fn(), onDone: vi.fn(), onError: vi.fn() });

describe('AudioQueue', () => {
  it('schedules chunks back to back', async () => {
    const { ctx, sources } = fakeContext();
    const q = new AudioQueue(ctx, events());
    q.push(chunk(2));
    q.push(chunk(3));
    await flush();
    expect(sources.map((s) => s.start.mock.calls[0]![0])).toEqual([0, 2]);
  });

  it('starts a late chunk at the current time', async () => {
    const { ctx, raw, sources } = fakeContext();
    const q = new AudioQueue(ctx, events());
    q.push(chunk(2));
    await flush();
    raw.currentTime = 10;
    q.push(chunk(1));
    await flush();
    expect(sources[1]!.start).toHaveBeenCalledWith(10);
  });

  it('decodes one chunk at a time, in push order', async () => {
    const pending: ((b: { duration: number }) => void)[] = [];
    const { ctx, raw, sources } = fakeContext(() => new Promise((resolve) => pending.push(resolve)));
    const q = new AudioQueue(ctx, events());
    q.push(chunk(2));
    q.push(chunk(3));
    await flush();
    expect(raw.decodeAudioData).toHaveBeenCalledTimes(1);
    pending[0]!({ duration: 2 });
    await flush();
    expect(raw.decodeAudioData).toHaveBeenCalledTimes(2);
    pending[1]!({ duration: 3 });
    await flush();
    expect(sources.map((s) => s.buffer?.duration)).toEqual([2, 3]);
  });

  it('decodes at most two chunks ahead of playback', async () => {
    const { ctx, raw, sources } = fakeContext();
    const q = new AudioQueue(ctx, events());
    for (let i = 0; i < 4; i++) q.push(chunk(1));
    await flush();
    expect(raw.decodeAudioData).toHaveBeenCalledTimes(2);
    expect(sources).toHaveLength(2);
    sources[0]!.onended!();
    await flush();
    expect(raw.decodeAudioData).toHaveBeenCalledTimes(3);
    expect(sources).toHaveLength(3);
  });

  it('lets go of a chunk once it has played', async () => {
    const { ctx, sources } = fakeContext();
    const q = new AudioQueue(ctx, events());
    q.push(chunk(1));
    q.push(chunk(1));
    await flush();
    sources[0]!.onended!();
    q.stop();
    expect(sources[0]!.stop).not.toHaveBeenCalled();
    expect(sources[1]!.stop).toHaveBeenCalled();
  });

  it('calls onFirstChunk once', async () => {
    const { ctx } = fakeContext();
    const e = events();
    const q = new AudioQueue(ctx, e);
    q.push(chunk(1));
    q.push(chunk(1));
    await flush();
    expect(e.onFirstChunk).toHaveBeenCalledTimes(1);
  });

  it('calls onDone once, after finish and the last chunk ends', async () => {
    const { ctx, sources } = fakeContext();
    const e = events();
    const q = new AudioQueue(ctx, e);
    q.push(chunk(1));
    q.push(chunk(1));
    await flush();
    q.finish(2);
    sources[0]!.onended!();
    expect(e.onDone).not.toHaveBeenCalled();
    sources[1]!.onended!();
    expect(e.onDone).toHaveBeenCalledTimes(1);
  });

  it('calls onDone when finish comes after every chunk ended', async () => {
    const { ctx, sources } = fakeContext();
    const e = events();
    const q = new AudioQueue(ctx, e);
    q.push(chunk(1));
    await flush();
    sources[0]!.onended!();
    q.finish(1);
    expect(e.onDone).toHaveBeenCalledTimes(1);
  });

  it('reports a decode failure as bad_audio and schedules nothing more', async () => {
    const { ctx, sources } = fakeContext();
    const e = events();
    const q = new AudioQueue(ctx, e);
    q.push(chunk(0));
    q.push(chunk(2));
    await flush();
    expect(e.onError).toHaveBeenCalledTimes(1);
    expect(e.onError.mock.calls[0]![0]).toMatchObject({
      kind: 'bad_audio',
      message: "Couldn't play the audio the server sent. Try another audio format in settings.",
    });
    expect(sources).toHaveLength(0);
  });

  it('stop() stops started sources and sends no more events', async () => {
    const { ctx, sources } = fakeContext();
    const e = events();
    const q = new AudioQueue(ctx, e);
    q.push(chunk(1));
    await flush();
    q.stop();
    expect(sources[0]!.stop).toHaveBeenCalled();
    q.push(chunk(1));
    q.finish(2);
    sources[0]!.onended?.();
    await flush();
    expect(sources).toHaveLength(1);
    expect(e.onDone).not.toHaveBeenCalled();
  });
});
