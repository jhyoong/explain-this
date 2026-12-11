<script lang="ts">
  import { onMount } from 'svelte';
  import { browser } from 'wxt/browser';
  import { LlmError } from '../../lib/errors';
  import { listModels, resolveModel, sendTestMessage, type Endpoint } from '../../lib/llm';
  import { DEFAULT_SYSTEM_PROMPT } from '../../lib/prompt';
  import {
    DEFAULT_SETTINGS,
    LOCAL_ORIGIN_PATTERNS,
    PRESETS,
    isLocalUrl,
    loadApiKey,
    loadSettings,
    normalizeBaseUrl,
    originPattern,
    saveApiKey,
    saveSettings,
    validateSettings,
    type Settings,
    type SettingsErrors,
  } from '../../lib/settings';

  type Status = { state: 'idle' | 'running' | 'ok' | 'error'; text: string };
  const IDLE: Status = { state: 'idle', text: '' };

  let form = $state<Settings>({ ...DEFAULT_SETTINGS });
  let apiKey = $state('');
  let showKey = $state(false);
  let errors = $state<SettingsErrors>({});
  let saveStatus = $state<Status>(IDLE);

  let models = $state<string[]>([]);
  let modelsStatus = $state<Status>(IDLE);
  let testStatus = $state<Status>(IDLE);
  let replyStatus = $state<Status>(IDLE);

  let permission = $state<'unknown' | 'granted' | 'missing'>('unknown');
  let localMissing = $state(false);

  const baseUrl = $derived(normalizeBaseUrl(form.baseUrl));
  const pattern = $derived(validUrl(baseUrl) ? originPattern(baseUrl) : '');

  function validUrl(url: string): boolean {
    try {
      const { protocol } = new URL(url);
      return protocol === 'http:' || protocol === 'https:';
    } catch {
      return false;
    }
  }

  function endpoint(): Endpoint {
    return { baseUrl, apiKey: apiKey.trim() };
  }

  function describeError(err: unknown): string {
    if (err instanceof LlmError) {
      if (err.kind === 'not_found' && !/\/v1$/.test(baseUrl)) {
        return `${err.message} Try adding /v1 to the end of the base URL.`;
      }
      return err.message;
    }
    return String(err);
  }

  async function checkPermissions(forPattern: string) {
    localMissing = !(await browser.permissions.contains({ origins: LOCAL_ORIGIN_PATTERNS }));
    if (!forPattern) {
      permission = 'unknown';
      return;
    }
    const granted = await browser.permissions.contains({ origins: [forPattern] });
    // Ignore the answer if the URL changed while we waited.
    if (forPattern === pattern) permission = granted ? 'granted' : 'missing';
  }

  // permissions.request must be called directly from the click handler,
  // before any await, or Firefox refuses it.
  function grant(origins: string[]) {
    browser.permissions
      .request({ origins })
      .then(() => checkPermissions(pattern))
      .catch((err) => (saveStatus = { state: 'error', text: String(err) }));
  }

  async function refreshModels(quiet = false) {
    modelsStatus = quiet ? IDLE : { state: 'running', text: 'Loading models…' };
    try {
      models = await listModels(endpoint());
      modelsStatus = models.length === 0 ? { state: 'error', text: 'The server listed no models.' } : IDLE;
    } catch (err) {
      models = [];
      modelsStatus = quiet ? IDLE : { state: 'error', text: describeError(err) };
    }
  }

  async function hasAccess(): Promise<boolean> {
    if (!pattern) {
      testStatus = { state: 'error', text: 'Enter a valid base URL first.' };
      return false;
    }
    if (!(await browser.permissions.contains({ origins: [pattern] }))) {
      testStatus = { state: 'error', text: `No permission to access ${pattern}. Click "Grant access" below.` };
      permission = 'missing';
      return false;
    }
    return true;
  }

  async function testConnection() {
    replyStatus = IDLE;
    if (!(await hasAccess())) return;
    testStatus = { state: 'running', text: 'Connecting…' };
    try {
      models = await listModels(endpoint());
      const n = models.length;
      testStatus = { state: 'ok', text: `Connected. Found ${n} model${n === 1 ? '' : 's'}.` };
    } catch (err) {
      testStatus = { state: 'error', text: describeError(err) };
    }
  }

  async function sendTest() {
    if (!(await hasAccess())) return;
    replyStatus = { state: 'running', text: 'Waiting for the model…' };
    try {
      const model = await resolveModel(endpoint(), form.model.trim());
      const reply = (await sendTestMessage(endpoint(), model)).trim();
      replyStatus = reply
        ? { state: 'ok', text: `The model replied: "${reply}"` }
        : { state: 'ok', text: 'The model replied with an empty message.' };
    } catch (err) {
      replyStatus = { state: 'error', text: describeError(err) };
    }
  }

  function save() {
    const settings: Settings = { ...$state.snapshot(form), baseUrl, model: form.model.trim() };
    errors = validateSettings(settings);
    if (Object.keys(errors).length > 0) {
      saveStatus = { state: 'error', text: 'Fix the errors above, then save again.' };
      return;
    }
    const origin = originPattern(settings.baseUrl);
    // Request before any await so the click still counts as user input.
    const granted = isLocalUrl(settings.baseUrl)
      ? Promise.resolve(true)
      : browser.permissions.request({ origins: [origin] });
    granted
      .then(async (ok) => {
        await saveSettings(settings);
        await saveApiKey(apiKey);
        form.baseUrl = settings.baseUrl;
        saveStatus = ok
          ? { state: 'ok', text: 'Saved.' }
          : {
              state: 'error',
              text: `Saved, but access to ${origin} was not granted. Explain this can't reach the server until you grant it.`,
            };
        await checkPermissions(pattern);
      })
      .catch((err) => (saveStatus = { state: 'error', text: `Could not save: ${String(err)}` }));
  }

  $effect(() => {
    void checkPermissions(pattern);
  });

  onMount(async () => {
    form = await loadSettings();
    apiKey = await loadApiKey();
    if (pattern && (await browser.permissions.contains({ origins: [pattern] }))) {
      void refreshModels(true);
    }
  });
</script>

<main>
  <h1>Explain This settings</h1>

  <section>
    <h2>Endpoint</h2>
    <div class="presets">
      <span>Presets:</span>
      {#each PRESETS as preset (preset.name)}
        <button type="button" onclick={() => (form.baseUrl = preset.baseUrl)}>{preset.name}</button>
      {/each}
    </div>

    <label for="baseUrl">Base URL</label>
    <input id="baseUrl" type="url" bind:value={form.baseUrl} placeholder="http://localhost:8080/v1" />
    {#if errors.baseUrl}<p class="error">{errors.baseUrl}</p>{/if}

    <label for="apiKey">API key</label>
    <div class="row">
      <input
        id="apiKey"
        type={showKey ? 'text' : 'password'}
        bind:value={apiKey}
        placeholder="Leave empty if the server has no key"
        autocomplete="off"
      />
      <button type="button" onclick={() => (showKey = !showKey)}>{showKey ? 'Hide' : 'Show'}</button>
    </div>

    <label for="model">Model</label>
    <div class="row">
      <input id="model" list="model-list" bind:value={form.model} placeholder="Empty: use the server's only model" />
      <button type="button" onclick={() => refreshModels()}>Refresh</button>
    </div>
    <datalist id="model-list">
      {#each models as m (m)}<option value={m}></option>{/each}
    </datalist>
    {#if modelsStatus.text}<p class={modelsStatus.state}>{modelsStatus.text}</p>{/if}
    {#if models.length > 0}<p class="hint">{models.length} model{models.length === 1 ? '' : 's'} available.</p>{/if}
  </section>

  <section>
    <h2>Test connection</h2>
    <div class="row">
      <button type="button" onclick={testConnection}>Test connection</button>
      <button type="button" onclick={sendTest}>Send test message</button>
    </div>
    <p class="hint">Uses the values above, even before you save.</p>
    {#if testStatus.text}<p class={testStatus.state}>{testStatus.text}</p>{/if}
    {#if replyStatus.text}<p class={replyStatus.state}>{replyStatus.text}</p>{/if}
  </section>

  <section>
    <h2>Context</h2>
    <fieldset>
      <legend>Page text to send</legend>
      <label class="inline"><input type="radio" bind:group={form.contextMode} value="full" /> Full page</label>
      <label class="inline">
        <input type="radio" bind:group={form.contextMode} value="main" /> Main content (article text only)
      </label>
    </fieldset>

    <label for="contextWindow">Context window (tokens)</label>
    <input id="contextWindow" type="number" min="1024" step="1" bind:value={form.contextWindow} />
    <p class="hint">Match the context size your server was started with.</p>
    {#if errors.contextWindow}<p class="error">{errors.contextWindow}</p>{/if}

    <label for="maxAnswerTokens">Max answer length (tokens)</label>
    <input id="maxAnswerTokens" type="number" min="1" step="1" bind:value={form.maxAnswerTokens} />
    {#if errors.maxAnswerTokens}<p class="error">{errors.maxAnswerTokens}</p>{/if}
  </section>

  <section>
    <h2>Generation</h2>
    <label for="temperature">Temperature (0 to 2)</label>
    <input id="temperature" type="number" min="0" max="2" step="0.1" bind:value={form.temperature} />
    {#if errors.temperature}<p class="error">{errors.temperature}</p>{/if}

    <label for="systemPrompt">System prompt</label>
    <textarea id="systemPrompt" rows="7" bind:value={form.systemPrompt}></textarea>
    <button type="button" onclick={() => (form.systemPrompt = DEFAULT_SYSTEM_PROMPT)}>Reset to default</button>
  </section>

  <section>
    <h2>Display</h2>
    <fieldset>
      <legend>Model reasoning ("thinking")</legend>
      <label class="inline">
        <input type="radio" bind:group={form.showReasoning} value="collapsed" /> Show in a collapsed section
      </label>
      <label class="inline"><input type="radio" bind:group={form.showReasoning} value="hidden" /> Hide</label>
    </fieldset>
  </section>

  <section>
    <h2>Permission</h2>
    {#if permission === 'granted'}
      <p class="ok">The extension can access {pattern}.</p>
    {:else if permission === 'missing'}
      <p class="error">The extension can't access {pattern} yet.</p>
      <button type="button" onclick={() => grant([pattern])}>Grant access</button>
    {:else}
      <p class="hint">Enter a valid base URL to check access.</p>
    {/if}
    {#if localMissing}
      <p class="error">Access to localhost was removed (for example in about:addons).</p>
      <button type="button" onclick={() => grant(LOCAL_ORIGIN_PATTERNS)}>Grant localhost access</button>
    {/if}
  </section>

  <div class="save">
    <button type="button" class="primary" onclick={save}>Save</button>
    {#if saveStatus.text}<span class={saveStatus.state}>{saveStatus.text}</span>{/if}
  </div>
</main>

<style>
  :global(:root) {
    color-scheme: light dark;
    --bg: #ffffff;
    --fg: #1d1d1f;
    --muted: #6e6e73;
    --border: #d2d2d7;
    --field: #ffffff;
    --accent: #0a66c2;
    --ok: #1a7f37;
    --err: #c0362c;
  }
  @media (prefers-color-scheme: dark) {
    :global(:root) {
      --bg: #1c1c1e;
      --fg: #f2f2f7;
      --muted: #a1a1a6;
      --border: #3a3a3c;
      --field: #2c2c2e;
      --accent: #4c9aff;
      --ok: #4ac26b;
      --err: #ff6b5e;
    }
  }
  :global(body) {
    margin: 0;
    background: var(--bg);
    color: var(--fg);
    font: 14px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif;
  }
  main {
    max-width: 640px;
    margin: 0 auto;
    padding: 24px 20px 96px;
  }
  h1 {
    font-size: 22px;
    margin: 0 0 16px;
  }
  h2 {
    font-size: 16px;
    margin: 0 0 12px;
  }
  section {
    border-top: 1px solid var(--border);
    padding: 16px 0;
  }
  label {
    display: block;
    font-weight: 600;
    margin: 12px 0 4px;
  }
  label.inline {
    font-weight: normal;
    margin: 4px 0;
  }
  fieldset {
    border: none;
    margin: 0;
    padding: 0;
  }
  legend {
    font-weight: 600;
    margin-bottom: 4px;
  }
  input[type='url'],
  input[type='text'],
  input[type='password'],
  input[type='number'],
  input:not([type]),
  textarea {
    box-sizing: border-box;
    width: 100%;
    padding: 6px 8px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--field);
    color: var(--fg);
    font: inherit;
  }
  textarea {
    resize: vertical;
    margin-bottom: 8px;
  }
  .row {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  .presets {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  button {
    padding: 6px 12px;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--field);
    color: var(--fg);
    font: inherit;
    cursor: pointer;
    white-space: nowrap;
  }
  button:hover {
    border-color: var(--accent);
  }
  button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: #fff;
    padding: 8px 20px;
  }
  p {
    margin: 6px 0;
  }
  .hint,
  .running {
    color: var(--muted);
  }
  .ok {
    color: var(--ok);
  }
  .error {
    color: var(--err);
  }
  .save {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: center;
    padding: 12px;
    background: var(--bg);
    border-top: 1px solid var(--border);
  }
</style>
