<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import { browser, type Browser } from 'wxt/browser';
  import { emptyAnswerError, type ErrorKind } from '../../lib/errors';
  import { readPageText, type SelectionInfo } from '../../lib/extract';
  import {
    PORT_NAME,
    newRequestId,
    type ChatMessage,
    type OpenOptionsMessage,
    type PortRequest,
    type PortResponse,
  } from '../../lib/messages';
  import { isCloseKey, isSendKey } from '../../lib/keys';
  import { buildFirstMessage, buildHistory } from '../../lib/prompt';
  import { clampRect, loadSettings, savePanelRect, viewportSize, type PanelRect, type Settings } from '../../lib/settings';
  import { computeBudget, fitHistory, trimPage } from '../../lib/trim';
  import Message, { type ExchangeState } from './Message.svelte';
  import Notice from './Notice.svelte';

  interface Props {
    requestId: string;
    selection: SelectionInfo;
    initialRect: PanelRect;
    onClose: () => void;
  }

  let { selection, initialRect, onClose }: Props = $props();

  // The panel is remounted for every "Explain this", so initial values are all we need.
  // svelte-ignore state_referenced_locally
  let rect = $state<PanelRect>({ ...initialRect });
  let settings = $state<Settings | null>(null);
  let modeLabel = $state('');
  let notices = $state<{ id: number; text: string }[]>([]);
  /** An error that stops the panel before any request. */
  let fatal = $state<{ text: string; showSettings: boolean } | null>(null);
  let exchanges = $state<ExchangeState[]>([]);
  let lastError = $state<{ kind: ErrorKind; message: string } | null>(null);
  let input = $state('');
  let now = $state(Date.now());
  let selectionExpanded = $state(false);

  let root: HTMLDivElement;
  let messagesEl: HTMLDivElement;
  let stickToBottom = true;
  let firstMessage = '';
  let noticeId = 0;
  let droppedNoticeShown = false;

  // svelte-ignore state_referenced_locally
  const longSelection = selection.text.split('\n').length > 6 || selection.text.length > 500;
  const busy = $derived(exchanges.some((e) => e.state === 'waiting' || e.state === 'streaming'));
  const canAsk = $derived(!busy && !fatal && (exchanges[0]?.answer.trim().length ?? 0) > 0);
  /** Set when the last exchange ended with no answer text, so Retry is offered. */
  const emptyAnswer = $derived.by(() => {
    const last = exchanges[exchanges.length - 1];
    return last ? emptyAnswerError(last.state, last.answer, last.finishReason) : null;
  });

  const SETTINGS_ERRORS: ErrorKind[] = [
    'unreachable',
    'auth',
    'not_found',
    'model_not_found',
    'context_too_long',
    'permission',
  ];

  function addNotice(text: string) {
    notices.push({ id: ++noticeId, text });
  }

  /** Round large token counts for display: 42,317 becomes "42,300". */
  function about(tokens: number): string {
    return (tokens >= 1000 ? Math.round(tokens / 100) * 100 : tokens).toLocaleString('en-US');
  }

  function viewport(): [number, number] {
    return viewportSize(document, window);
  }

  // Requests. One port per request; disconnecting it stops generation in the background.

  let port: Browser.runtime.Port | null = null;
  let activeRequestId = '';
  let pingTimer: ReturnType<typeof setInterval> | undefined;

  function endRequest() {
    clearInterval(pingTimer);
    pingTimer = undefined;
    const old = port;
    port = null;
    old?.disconnect();
  }

  function send(index: number) {
    if (!settings) return;
    endRequest();
    const exchange = exchanges[index]!;
    Object.assign(exchange, { answer: '', reasoning: '', state: 'waiting', startedAt: Date.now(), finishReason: null });
    lastError = null;
    now = Date.now();

    const history: ChatMessage[] = buildHistory(
      settings.systemPrompt,
      firstMessage,
      $state.snapshot(exchanges),
      index,
    );
    const fit = fitHistory(history, settings.contextWindow, settings.maxAnswerTokens);
    if (!fit.fits) {
      exchange.state = 'error';
      lastError = {
        kind: 'context_too_long',
        message:
          index === 0
            ? 'The context window setting is too small for this request.'
            : 'This conversation no longer fits the context window. Highlight text and choose "Explain this" again to start over.',
      };
      return;
    }
    if (fit.dropped && !droppedNoticeShown) {
      addNotice('Older follow-ups were dropped to fit the context window.');
      droppedNoticeShown = true;
    }
    const messages = fit.messages;

    const requestId = newRequestId();
    const p = browser.runtime.connect({ name: PORT_NAME });
    port = p;
    activeRequestId = requestId;

    p.onMessage.addListener((message: PortResponse) => {
      if (port !== p || message.requestId !== requestId) return;
      if (message.type === 'delta') {
        if (message.content) exchange.answer += message.content;
        if (message.reasoning) exchange.reasoning += message.reasoning;
        exchange.state = 'streaming';
      } else if (message.type === 'done') {
        exchange.state = 'done';
        exchange.finishReason = message.finishReason;
        endRequest();
      } else if (message.type === 'error') {
        if (message.kind === 'aborted') {
          exchange.state = 'stopped';
        } else {
          exchange.state = 'error';
          lastError = { kind: message.kind, message: message.message };
        }
        endRequest();
      }
    });

    p.onDisconnect.addListener(() => {
      if (port !== p) return;
      port = null;
      clearInterval(pingTimer);
      if (exchange.state === 'waiting' || exchange.state === 'streaming') {
        exchange.state = 'error';
        lastError = { kind: 'server', message: 'The connection to the extension closed before the answer finished.' };
      }
    });

    post({ type: 'start', requestId, messages });
    // Keep Chrome's background service worker awake during long prompt processing.
    pingTimer = setInterval(() => post({ type: 'ping' }), 20_000);
  }

  function post(message: PortRequest) {
    try {
      port?.postMessage(message);
    } catch {
      // The port closed. onDisconnect handles it.
    }
  }

  function stop() {
    const exchange = exchanges.find((e) => e.state === 'waiting' || e.state === 'streaming');
    if (!exchange) return;
    post({ type: 'stop', requestId: activeRequestId });
    exchange.state = 'stopped';
    endRequest();
  }

  function ask() {
    const question = input.trim();
    if (!question || !canAsk) return;
    input = '';
    exchanges.push({
      question,
      answer: '',
      reasoning: '',
      state: 'waiting',
      startedAt: Date.now(),
      finishReason: null,
    });
    stickToBottom = true;
    send(exchanges.length - 1);
  }

  function retry() {
    send(exchanges.length - 1);
  }

  function openSettings() {
    const message: OpenOptionsMessage = { type: 'openOptions' };
    void browser.runtime.sendMessage(message);
  }

  // Keyboard

  function onPanelKeydown(e: KeyboardEvent) {
    if (isCloseKey(e)) {
      e.preventDefault();
      onClose();
    }
  }

  function onInputKeydown(e: KeyboardEvent) {
    if (isSendKey(e)) {
      e.preventDefault();
      ask();
    }
  }

  // Drag by the header and resize from the corner, using pointer capture.

  let gesture: { kind: 'move' | 'resize'; x: number; y: number; start: PanelRect } | null = null;

  function startGesture(kind: 'move' | 'resize', e: PointerEvent) {
    if (e.button !== 0) return;
    if (kind === 'move' && (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    gesture = { kind, x: e.clientX, y: e.clientY, start: { ...rect } };
  }

  function moveGesture(e: PointerEvent) {
    if (!gesture) return;
    const dx = e.clientX - gesture.x;
    const dy = e.clientY - gesture.y;
    const s = gesture.start;
    const next =
      gesture.kind === 'move'
        ? { ...s, left: s.left + dx, top: s.top + dy }
        : { ...s, width: s.width + dx, height: s.height + dy };
    rect = clampRect(next, ...viewport());
  }

  function endGesture() {
    if (!gesture) return;
    gesture = null;
    void savePanelRect($state.snapshot(rect));
  }

  // Scrolling: follow new text unless the user scrolled up.

  function onScroll() {
    stickToBottom = messagesEl.scrollTop + messagesEl.clientHeight >= messagesEl.scrollHeight - 30;
  }

  $effect(() => {
    for (const e of exchanges) void (e.answer.length + e.reasoning.length + e.state.length);
    void lastError;
    void tick().then(() => {
      if (stickToBottom && messagesEl) messagesEl.scrollTop = messagesEl.scrollHeight;
    });
  });

  // Elapsed-time counter while waiting for the first token.
  $effect(() => {
    if (!busy) return;
    const timer = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(timer);
  });

  // Start

  async function start() {
    settings = await loadSettings();
    const page = readPageText(settings.contextMode, selection);
    modeLabel = page.mode === 'main' ? 'Main content' : 'Full page';
    if (page.fallbackUsed) addNotice("Couldn't find your selection in the main content, so the full page was used.");

    const title = document.title;
    const url = location.href;
    const budget = computeBudget({
      contextWindow: settings.contextWindow,
      maxAnswerTokens: settings.maxAnswerTokens,
      systemPrompt: settings.systemPrompt,
      selection: selection.text,
      extra: `${title}\n${url}`,
    });
    if (budget.tooSmall) {
      fatal = { text: 'The context window setting is too small for this request.', showSettings: true };
      return;
    }
    if (budget.selectionCut) addNotice('Your selection is very long, so only the first part was sent.');

    const trim = trimPage(page.text, budget.selection, selection.relativePos, budget.pageBudget);
    if (trim.trimmed) {
      addNotice(
        `This page is about ${about(trim.originalTokens)} tokens. Your settings leave room for about ` +
          `${about(budget.pageBudget)}, so only the part around your selection was sent.`,
      );
    }

    firstMessage = buildFirstMessage({ title, url, pageText: trim.text, selection: budget.selection, trimmed: trim.trimmed });
    exchanges.push({
      question: null,
      answer: '',
      reasoning: '',
      state: 'waiting',
      startedAt: Date.now(),
      finishReason: null,
    });
    send(0);
  }

  onMount(() => {
    root.focus({ preventScroll: true });
    start().catch((err: unknown) => {
      fatal = {
        text: `Couldn't read this page: ${err instanceof Error ? err.message : String(err)}`,
        showSettings: false,
      };
    });
  });

  onDestroy(endRequest);
</script>

<svelte:window onresize={() => (rect = clampRect(rect, ...viewport()))} />

<div
  class="panel"
  bind:this={root}
  tabindex="-1"
  role="dialog"
  aria-label="Explain"
  onkeydown={onPanelKeydown}
  style:left="{rect.left}px"
  style:top="{rect.top}px"
  style:width="{rect.width}px"
  style:height="{rect.height}px"
>
  <!-- svelte-ignore a11y_no_static_element_interactions (drag handle; the panel works without dragging) -->
  <header
    class="header"
    onpointerdown={(e) => startGesture('move', e)}
    onpointermove={moveGesture}
    onpointerup={endGesture}
    onpointercancel={endGesture}
  >
    <span class="title">Explain</span>
    <span class="meta">
      {#if settings}{settings.model || 'auto model'}{#if modeLabel} · {modeLabel}{/if}{/if}
    </span>
    <button type="button" class="icon" title="Open settings" onclick={openSettings}>Settings</button>
    <button type="button" class="icon" title="Close (Esc)" aria-label="Close" onclick={onClose}>✕</button>
  </header>

  {#if notices.length > 0 || fatal}
    <div class="notices">
      {#each notices as notice (notice.id)}
        <Notice text={notice.text} onDismiss={() => (notices = notices.filter((n) => n.id !== notice.id))} />
      {/each}
      {#if fatal}
        <Notice
          text={fatal.text}
          error
          actions={fatal.showSettings ? [{ label: 'Open settings', onclick: openSettings }] : []}
        />
      {/if}
    </div>
  {/if}

  <div class="messages" bind:this={messagesEl} onscroll={onScroll}>
    <div>
      <blockquote class="selection" class:collapsed={longSelection && !selectionExpanded}>{selection.text}</blockquote>
      {#if longSelection}
        <button type="button" class="link" onclick={() => (selectionExpanded = !selectionExpanded)}>
          {selectionExpanded ? 'Show less' : 'Show more'}
        </button>
      {/if}
    </div>

    {#each exchanges as exchange, i (i)}
      <Message {exchange} showReasoning={settings?.showReasoning ?? 'collapsed'} {now} />
    {/each}

    {#if lastError}
      <Notice
        text={lastError.message}
        error
        actions={[
          { label: 'Retry', onclick: retry },
          ...(SETTINGS_ERRORS.includes(lastError.kind) ? [{ label: 'Open settings', onclick: openSettings }] : []),
        ]}
      />
    {/if}
    {#if emptyAnswer}
      <Notice
        text={emptyAnswer.message}
        error
        actions={[
          { label: 'Retry', onclick: retry },
          ...(emptyAnswer.showSettings ? [{ label: 'Open settings', onclick: openSettings }] : []),
        ]}
      />
    {/if}
  </div>

  <div class="composer">
    <textarea
      rows="1"
      placeholder={canAsk ? 'Ask a follow-up question' : ''}
      bind:value={input}
      disabled={!canAsk}
      onkeydown={onInputKeydown}
      aria-label="Follow-up question"
    ></textarea>
    {#if busy}
      <button type="button" class="stop" onclick={stop}>Stop</button>
    {:else}
      <button type="button" onclick={ask} disabled={!canAsk || !input.trim()}>Send</button>
    {/if}
  </div>

  <div
    class="resize"
    aria-hidden="true"
    onpointerdown={(e) => startGesture('resize', e)}
    onpointermove={moveGesture}
    onpointerup={endGesture}
    onpointercancel={endGesture}
  ></div>
</div>
