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

/**
 * Plays audio chunks in the order they are pushed, back to back with no gap.
 * Web Audio loads no URL, so a page's media-src policy can't block it.
 */
export class AudioQueue {
  private readonly ctx: AudioContextLike;
  private readonly events: AudioQueueEvents;
  private chain: Promise<void> = Promise.resolve();
  private readonly sources: AudioBufferSourceNode[] = [];
  private nextStart = 0;
  private ended = 0;
  private total: number | null = null;
  private stopped = false;

  constructor(ctx: AudioContextLike, events: AudioQueueEvents) {
    this.ctx = ctx;
    this.events = events;
  }

  /** Decode one chunk after the one before it, then schedule it. */
  push(data: ArrayBuffer): void {
    this.chain = this.chain.then(() => this.schedule(data));
  }

  /** No more chunks will come. onDone fires once all `total` chunks ended. */
  finish(total: number): void {
    this.total = total;
    this.checkDone();
  }

  /** Stop playing now. No events fire after this. */
  stop(): void {
    this.stopped = true;
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        // Not started yet, or the context is closed.
      }
    }
  }

  private async schedule(data: ArrayBuffer): Promise<void> {
    if (this.stopped) return;
    try {
      const buffer = await this.ctx.decodeAudioData(data);
      if (this.stopped) return;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.ctx.destination);
      source.onended = () => {
        this.ended++;
        this.checkDone();
      };
      const when = Math.max(this.ctx.currentTime, this.nextStart);
      source.start(when);
      this.nextStart = when + buffer.duration;
      this.sources.push(source);
      if (this.sources.length === 1) this.events.onFirstChunk?.();
    } catch {
      if (this.stopped) return;
      this.stop();
      this.events.onError(decodeAudioError());
    }
  }

  private checkDone(): void {
    if (this.stopped || this.total === null || this.ended < this.total) return;
    this.stopped = true;
    this.events.onDone();
  }
}
