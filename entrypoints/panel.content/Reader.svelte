<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { browser, type Browser } from 'wxt/browser';
  import { AudioQueue } from '../../lib/audio';
  import { base64ToBytes } from '../../lib/base64';
  import type { ErrorKind } from '../../lib/errors';
  import {
    TTS_PORT_NAME,
    newRequestId,
    type OpenOptionsMessage,
    type TtsPortRequest,
    type TtsPortResponse,
  } from '../../lib/messages';

  interface Props {
    text: string;
    onClose: () => void;
  }

  let { text, onClose }: Props = $props();

  type ReaderState = 'loading' | 'playing' | 'blocked' | 'error';

  /** An error closes by itself after this long. */
  const ERROR_TIMEOUT_MS = 8000;
  /** How long the context may stay suspended after the first chunk before autoplay counts as blocked. */
  const BLOCKED_AFTER_MS = 1000;
  /** Keeps Chrome's background service worker awake while chunks are generated. */
  const PING_MS = 20_000;

  const LABELS: Record<Exclude<ReaderState, 'error'>, string> = {
    loading: 'Preparing audio. Click to cancel.',
    playing: 'Stop reading',
    blocked: 'Click to start reading',
  };

  let readerState = $state<ReaderState>('loading');
  let error = $state<{ kind: ErrorKind; message: string } | null>(null);

  let ctx: AudioContext | null = null;
  let queue: AudioQueue | null = null;
  let port: Browser.runtime.Port | null = null;
  let requestId = '';
  let scheduled = false;
  /** The background sent "done": every chunk has arrived. */
  let allArrived = false;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let blockedTimer: ReturnType<typeof setTimeout> | undefined;
  let errorTimer: ReturnType<typeof setTimeout> | undefined;

  function post(message: TtsPortRequest) {
    try {
      port?.postMessage(message);
    } catch {
      // The port closed. onDisconnect handles it.
    }
  }

  function endPort() {
    clearInterval(pingTimer);
    const old = port;
    port = null;
    old?.disconnect();
  }

  /** Stop requests and audio. Safe to call more than once. */
  function cleanup() {
    clearTimeout(blockedTimer);
    queue?.stop();
    if (port) post({ type: 'stop', requestId });
    endPort();
    const old = ctx;
    ctx = null;
    old?.close().catch(() => {});
  }

  function fail(kind: ErrorKind, message: string) {
    cleanup();
    error = { kind, message };
    readerState = 'error';
    errorTimer = setTimeout(onClose, ERROR_TIMEOUT_MS);
  }

  function onFirstChunk() {
    scheduled = true;
    if (ctx?.state === 'running') {
      readerState = 'playing';
      return;
    }
    // The page may lack the user activation that autoplay needs.
    blockedTimer = setTimeout(() => {
      if (ctx?.state === 'suspended' && readerState === 'loading') readerState = 'blocked';
    }, BLOCKED_AFTER_MS);
  }

  function onStateChange() {
    if (ctx?.state === 'running' && scheduled && (readerState === 'loading' || readerState === 'blocked')) {
      readerState = 'playing';
    }
  }

  function finished() {
    cleanup();
    onClose();
  }

  function onIconClick() {
    if (readerState === 'blocked') {
      // This click is the user activation the browser asked for.
      void ctx?.resume();
      return;
    }
    cleanup();
    onClose();
  }

  function openSettings() {
    const message: OpenOptionsMessage = { type: 'openOptions' };
    void browser.runtime.sendMessage(message);
    onClose();
  }

  onMount(() => {
    const audio = new AudioContext();
    ctx = audio;
    audio.onstatechange = onStateChange;
    queue = new AudioQueue(audio, { onFirstChunk, onDone: finished, onError: (err) => fail(err.kind, err.message) });

    requestId = newRequestId();
    const p = browser.runtime.connect({ name: TTS_PORT_NAME });
    port = p;

    p.onMessage.addListener((message: TtsPortResponse) => {
      if (port !== p || message.requestId !== requestId) return;
      if (message.type === 'audio') {
        queue?.push(base64ToBytes(message.data).buffer);
      } else if (message.type === 'done') {
        allArrived = true;
        endPort();
        queue?.finish(message.chunks);
      } else if (message.type === 'error') {
        if (message.kind === 'aborted') finished();
        else fail(message.kind, message.message);
      }
    });

    p.onDisconnect.addListener(() => {
      if (port !== p) return;
      port = null;
      clearInterval(pingTimer);
      if (!allArrived) fail('server', 'The connection to the extension closed before the audio finished.');
    });

    post({ type: 'start', requestId, text });
    pingTimer = setInterval(() => post({ type: 'ping' }), PING_MS);
  });

  onDestroy(() => {
    clearTimeout(errorTimer);
    cleanup();
  });
</script>

<div class="reader">
  {#if readerState === 'error' && error}
    <div class="error" role="alert">
      <p>{error.message}</p>
      <div class="actions">
        {#if error.kind !== 'server'}
          <button type="button" onclick={openSettings}>Open settings</button>
        {/if}
        <button type="button" onclick={onClose}>Close</button>
      </div>
    </div>
  {:else if readerState !== 'error'}
    <button
      type="button"
      class="icon {readerState}"
      aria-label={LABELS[readerState]}
      title={LABELS[readerState]}
      onclick={onIconClick}
    >
      {#if readerState === 'blocked'}
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M8 5v14l11-7z" fill="currentColor" />
        </svg>
      {:else}
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
          <path
            d="M16 8.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      {/if}
    </button>
  {/if}
</div>
