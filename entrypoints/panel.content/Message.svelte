<script lang="ts">
  import { renderMarkdown } from '../../lib/markdown';
  import type { ShowReasoning } from '../../lib/settings';

  export interface ExchangeState {
    /** Null for the first exchange, whose question is the highlight. */
    question: string | null;
    answer: string;
    reasoning: string;
    state: 'waiting' | 'streaming' | 'done' | 'stopped' | 'error';
    startedAt: number;
    finishReason: string | null;
  }

  interface Props {
    exchange: ExchangeState;
    showReasoning: ShowReasoning;
    now: number;
  }

  let { exchange, showReasoning, now }: Props = $props();

  let copied = $state(false);
  const html = $derived(renderMarkdown(exchange.answer));
  const waitSeconds = $derived(Math.max(0, Math.floor((now - exchange.startedAt) / 1000)));
  const thinkingOnly = $derived(exchange.state === 'streaming' && !exchange.answer && !!exchange.reasoning);

  /** Copy to the clipboard. `button` is the clicked button; the fallback textarea goes next to it. */
  async function copyText(text: string, button: HTMLElement): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // navigator.clipboard is missing on http:// pages. Fall back to a hidden textarea.
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      button.after(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      button.focus();
      return ok;
    }
  }

  async function copyAnswer(e: MouseEvent) {
    if (await copyText(exchange.answer, e.currentTarget as HTMLElement)) {
      copied = true;
      setTimeout(() => (copied = false), 1500);
    }
  }

  async function onMarkdownClick(e: MouseEvent) {
    const button = (e.target as HTMLElement).closest('button.copy-code') as HTMLElement | null;
    if (!button) return;
    const code = button.parentElement?.querySelector('pre code')?.textContent ?? '';
    if (await copyText(code, button)) {
      button.textContent = 'Copied';
      setTimeout(() => (button.textContent = 'Copy'), 1500);
    }
  }
</script>

{#if exchange.question !== null}
  <div class="question">{exchange.question}</div>
{/if}

<div class="answer">
  {#if exchange.reasoning && showReasoning === 'collapsed'}
    <details class="thinking">
      <summary>{thinkingOnly ? 'Thinking…' : 'Thinking'}</summary>
      <div class="reasoning">{exchange.reasoning}</div>
    </details>
  {:else if thinkingOnly}
    <p class="status">Thinking…</p>
  {/if}

  {#if exchange.state === 'waiting'}
    <p class="waiting">Waiting for model… {waitSeconds}s</p>
  {/if}

  {#if exchange.answer}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (click delegation for code copy buttons, which are real buttons) -->
    <div class="markdown" onclick={onMarkdownClick}>{@html html}</div>
  {/if}

  {#if exchange.state === 'stopped'}
    <p class="status">Stopped.</p>
  {/if}
  {#if exchange.state === 'done' && exchange.finishReason === 'length'}
    <p class="status">The answer hit the max answer length.</p>
  {/if}

  {#if exchange.answer && (exchange.state === 'done' || exchange.state === 'stopped')}
    <div class="answer-actions">
      <button type="button" class="copy" onclick={copyAnswer}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  {/if}
</div>
