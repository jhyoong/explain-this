<script lang="ts">
  import { onMount } from 'svelte';
  import { browser } from 'wxt/browser';
  import { readPageText, type PageText, type SelectionInfo } from '../../lib/extract';
  import type { OpenOptionsMessage } from '../../lib/messages';
  import { clampRect, loadSettings, savePanelRect, type PanelRect, type Settings } from '../../lib/settings';
  import { estimateTokens } from '../../lib/tokens';

  interface Props {
    requestId: string;
    selection: SelectionInfo;
    initialRect: PanelRect;
    onClose: () => void;
  }

  let { selection, initialRect, onClose }: Props = $props();

  // The panel is remounted for every request, so the initial value is all we need.
  // svelte-ignore state_referenced_locally
  let rect = $state<PanelRect>({ ...initialRect });
  let settings = $state<Settings | null>(null);
  let page = $state<PageText | null>(null);
  let root: HTMLDivElement;

  function viewport(): [number, number] {
    return [document.documentElement.clientWidth, document.documentElement.clientHeight];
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

  function openSettings() {
    const message: OpenOptionsMessage = { type: 'openOptions' };
    void browser.runtime.sendMessage(message);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }

  onMount(() => {
    root.focus();
    void (async () => {
      settings = await loadSettings();
      page = readPageText(settings.contextMode, selection);
    })();
  });
</script>

<svelte:window onresize={() => (rect = clampRect(rect, ...viewport()))} />

<div
  class="panel"
  bind:this={root}
  tabindex="-1"
  role="dialog"
  aria-label="Explain"
  onkeydown={onKeydown}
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
      {settings?.model || 'auto model'} · {page?.mode === 'main' ? 'Main content' : 'Full page'}
    </span>
    <button type="button" class="icon" title="Settings" onclick={openSettings}>Settings</button>
    <button type="button" class="icon" title="Close (Esc)" aria-label="Close" onclick={onClose}>✕</button>
  </header>

  <div class="messages">
    <blockquote class="selection">{selection.text}</blockquote>
    {#if page}
      <p class="debug">
        Page text: {page.text.length.toLocaleString()} characters, about
        {estimateTokens(page.text).toLocaleString()} tokens.
        {#if page.fallbackUsed}Main content fallback used.{/if}
      </p>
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
