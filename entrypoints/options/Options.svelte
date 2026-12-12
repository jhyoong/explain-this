<script lang="ts">
  import { onMount } from 'svelte';
  import { browser } from 'wxt/browser';
  import { listModels, resolveModel, sendTestMessage, type Endpoint } from '../../lib/llm';
  import { DEFAULT_SYSTEM_PROMPT } from '../../lib/prompt';
  import {
    DEFAULT_SETTINGS,
    DEFAULT_TTS_SETTINGS,
    LOCAL_ORIGIN_PATTERNS,
    PRESETS,
    isLocalUrl,
    loadApiKey,
    loadSettings,
    loadTtsApiKey,
    loadTtsSettings,
    normalizeBaseUrl,
    originPattern,
    saveApiKey,
    saveSettings,
    saveTtsApiKey,
    saveTtsSettings,
    validateSettings,
    validateTtsSettings,
    type Settings,
    type SettingsErrors,
    type TtsSettings,
    type TtsSettingsErrors,
  } from '../../lib/settings';
  import ReadThisSection from './ReadThisSection.svelte';
  import { describeError, isHttpUrl } from './util';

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

  let tts = $state<TtsSettings>({ ...DEFAULT_TTS_SETTINGS });
  let ttsKey = $state('');
  let ttsErrors = $state<TtsSettingsErrors>({});

  /** Host permission per origin pattern. A missing entry means not checked yet. */
  let granted = $state<Record<string, boolean>>({});
  let localMissing = $state(false);

  const baseUrl = $derived(normalizeBaseUrl(form.baseUrl));
  const pattern = $derived(isHttpUrl(baseUrl) ? originPattern(baseUrl) : '');
  const ttsBaseUrl = $derived(normalizeBaseUrl(tts.baseUrl));
  const ttsPattern = $derived(ttsBaseUrl && isHttpUrl(ttsBaseUrl) ? originPattern(ttsBaseUrl) : '');

  /** One row per distinct origin in the Permission section. */
  const accessRows = $derived.by(() => {
    if (pattern && ttsPattern === pattern) return [{ label: 'Explain this and Read this', pattern }];
    const rows: { label: string; pattern: string }[] = [];
    if (pattern) rows.push({ label: 'Explain this', pattern });
    if (ttsPattern) rows.push({ label: 'Read this', pattern: ttsPattern });
    return rows;
  });

  function endpoint(): Endpoint {
    return { baseUrl, apiKey: apiKey.trim() };
  }

  async function checkPermissions() {
    // Read before any await, so the $effect below tracks the rows.
    const patterns = accessRows.map((row) => row.pattern);
    localMissing = !(await browser.permissions.contains({ origins: LOCAL_ORIGIN_PATTERNS }));
    const results = await Promise.all(patterns.map((p) => browser.permissions.contains({ origins: [p] })));
    granted = Object.fromEntries(patterns.map((p, i) => [p, results[i] ?? false]));
  }

  // permissions.request must be called directly from the click handler,
  // before any await, or Firefox refuses it.
  function grant(origins: string[]) {
    browser.permissions
      .request({ origins })
      .then(() => checkPermissions())
      .catch((err) => (saveStatus = { state: 'error', text: String(err) }));
  }

  async function refreshModels(quiet = false) {
    modelsStatus = quiet ? IDLE : { state: 'running', text: 'Loading models…' };
    try {
      models = await listModels(endpoint());
      modelsStatus = models.length === 0 ? { state: 'error', text: 'The server listed no models.' } : IDLE;
    } catch (err) {
      models = [];
      modelsStatus = quiet ? IDLE : { state: 'error', text: describeError(err, baseUrl) };
    }
  }

  async function hasAccess(): Promise<boolean> {
    if (!pattern) {
      testStatus = { state: 'error', text: 'Enter a valid base URL first.' };
      return false;
    }
    if (!(await browser.permissions.contains({ origins: [pattern] }))) {
      testStatus = { state: 'error', text: `No permission to access ${pattern}. Click "Grant access" below.` };
      granted[pattern] = false;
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
      testStatus = { state: 'error', text: describeError(err, baseUrl) };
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
      replyStatus = { state: 'error', text: describeError(err, baseUrl) };
    }
  }

  function save() {
    const settings: Settings = { ...$state.snapshot(form), baseUrl, model: form.model.trim() };
    const ttsSettings: TtsSettings = {
      ...$state.snapshot(tts),
      baseUrl: ttsBaseUrl,
      model: tts.model.trim(),
      voice: tts.voice.trim(),
      instructions: tts.instructions.trim(),
    };
    errors = validateSettings(settings);
    ttsErrors = validateTtsSettings(ttsSettings);
    if (Object.keys(errors).length > 0 || Object.keys(ttsErrors).length > 0) {
      saveStatus = { state: 'error', text: 'Fix the errors above, then save again.' };
      return;
    }
    const urls = ttsSettings.baseUrl ? [settings.baseUrl, ttsSettings.baseUrl] : [settings.baseUrl];
    const origins = [...new Set(urls.filter((url) => !isLocalUrl(url)).map(originPattern))];
    // Request before any await so the click still counts as user input.
    const allowed = origins.length === 0 ? Promise.resolve(true) : browser.permissions.request({ origins });
    allowed
      .then(async (ok) => {
        await saveSettings(settings);
        await saveApiKey(apiKey);
        await saveTtsSettings(ttsSettings);
        await saveTtsApiKey(ttsKey);
        form.baseUrl = settings.baseUrl;
        tts.baseUrl = ttsSettings.baseUrl;
        saveStatus = ok
          ? { state: 'ok', text: 'Saved.' }
          : {
              state: 'error',
              text: `Saved, but access to ${origins.join(' and ')} was not granted. Grant it in the Permission section.`,
            };
        await checkPermissions();
      })
      .catch((err) => (saveStatus = { state: 'error', text: `Could not save: ${String(err)}` }));
  }

  $effect(() => {
    void checkPermissions();
  });

  onMount(async () => {
    form = await loadSettings();
    apiKey = await loadApiKey();
    tts = await loadTtsSettings();
    ttsKey = await loadTtsApiKey();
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
      <input id="model" bind:value={form.model} placeholder="Empty: use the server's only model" />
      <button type="button" onclick={() => refreshModels()}>Refresh</button>
    </div>
    {#if models.length > 0}
      <select
        aria-label="Models on the server"
        value={models.includes(form.model) ? form.model : ''}
        onchange={(e) => (form.model = e.currentTarget.value)}
      >
        <option value="">Pick one of {models.length} model{models.length === 1 ? '' : 's'} on the server</option>
        {#each models as m (m)}<option value={m}>{m}</option>{/each}
      </select>
    {/if}
    {#if modelsStatus.text}<p class={modelsStatus.state}>{modelsStatus.text}</p>{/if}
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

  <ReadThisSection
    bind:form={tts}
    bind:apiKey={ttsKey}
    errors={ttsErrors}
    explainBaseUrl={baseUrl}
    explainApiKey={apiKey.trim()}
  />

  <section>
    <h2>Permission</h2>
    {#each accessRows as row (row.pattern)}
      {#if granted[row.pattern] === true}
        <p class="ok">{row.label}: the extension can access {row.pattern}.</p>
      {:else if granted[row.pattern] === false}
        <p class="error">{row.label}: the extension can't access {row.pattern} yet.</p>
        <button type="button" onclick={() => grant([row.pattern])}>Grant access</button>
      {/if}
    {:else}
      <p class="hint">Enter a valid base URL to check access.</p>
    {/each}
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
