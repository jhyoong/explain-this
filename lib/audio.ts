import { decodeAudioError, type LlmError } from './errors';

/** The parts of AudioContext the queue uses, so tests can pass a fake. */
export interface AudioContextLike {
  readonly currentTime: number;
  readonly destination: AudioNode;
  decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer>;
  createBufferSource(): AudioBufferSourceNode;
}

export interface AudioQueueEvents {
  /** Once, when the first chunk is scheduled. */
  onFirstChunk?: () => void;
  /** Once, after finish(total) and the last chunk ended. */
  onDone: () => void;
  /** Once, when a chunk can't be decoded. */
  onError: (error: LlmError) => void;
}

/** Decoded chunks scheduled but not yet played. Decoded audio is large, so the rest waits encoded. */
const MAX_AHEAD = 2;

/**
 * Plays audio chunks in the order they are pushed, back to back with no gap.
 * Web Audio loads no URL, so a page's media-src policy can't block it.
 */
export class AudioQueue {
  private readonly ctx: AudioContextLike;
  private readonly events: AudioQueueEvents;
  /** Encoded chunks waiting to be decoded. */
  private readonly pending: ArrayBuffer[] = [];
  /** Sources scheduled and not yet ended. Ended ones are let go, so their audio can be freed. */
  private readonly playing = new Set<AudioBufferSourceNode>();
  private decoding = false;
  private nextStart = 0;
  private scheduled = 0;
  private ended = 0;
  private total: number | null = null;
  private stopped = false;

  constructor(ctx: AudioContextLike, events: AudioQueueEvents) {
    this.ctx = ctx;
    this.events = events;
  }

  /** Queue one encoded chunk. It is decoded once fewer than MAX_AHEAD chunks are scheduled. */
  push(data: ArrayBuffer): void {
    if (this.stopped) return;
    this.pending.push(data);
    void this.pump();
  }

  /** No more chunks will come. onDone fires once all `total` chunks ended. */
  finish(total: number): void {
    this.total = total;
    this.checkDone();
  }

  /** Stop playing now. No events fire after this. */
  stop(): void {
    this.stopped = true;
    this.pending.length = 0;
    for (const source of this.playing) {
      try {
        source.stop();
      } catch {
        // Not started yet, or the context is closed.
      }
    }
    this.playing.clear();
  }

  /** Decode and schedule chunks one at a time, in push order, up to MAX_AHEAD. */
  private async pump(): Promise<void> {
    if (this.decoding) return;
    this.decoding = true;
    try {
      while (!this.stopped && this.pending.length > 0 && this.playing.size < MAX_AHEAD) {
        const buffer = await this.ctx.decodeAudioData(this.pending.shift()!);
        if (this.stopped) return;
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(this.ctx.destination);
        source.onended = () => {
          this.playing.delete(source);
          this.ended++;
          this.checkDone();
          void this.pump();
        };
        const when = Math.max(this.ctx.currentTime, this.nextStart);
        source.start(when);
        this.nextStart = when + buffer.duration;
        this.playing.add(source);
        if (++this.scheduled === 1) this.events.onFirstChunk?.();
      }
    } catch {
      if (this.stopped) return;
      this.stop();
      this.events.onError(decodeAudioError());
    } finally {
      this.decoding = false;
    }
  }

  private checkDone(): void {
    if (this.stopped || this.total === null || this.ended < this.total) return;
    this.stopped = true;
    this.events.onDone();
  }
}
