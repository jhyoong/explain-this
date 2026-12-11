<script lang="ts">
  export interface NoticeAction {
    label: string;
    onclick: () => void;
  }

  interface Props {
    text: string;
    error?: boolean;
    actions?: NoticeAction[];
    onDismiss?: () => void;
  }

  let { text, error = false, actions = [], onDismiss }: Props = $props();
</script>

<div class="notice" class:error role={error ? 'alert' : 'status'}>
  <span class="text">{text}</span>
  {#each actions as action (action.label)}
    <button type="button" onclick={action.onclick}>{action.label}</button>
  {/each}
  {#if onDismiss}
    <button type="button" class="dismiss" aria-label="Dismiss" title="Dismiss" onclick={onDismiss}>✕</button>
  {/if}
</div>
