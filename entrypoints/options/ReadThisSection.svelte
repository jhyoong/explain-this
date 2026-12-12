<script lang="ts">
  import { browser } from 'wxt/browser';
  import { AudioQueue } from '../../lib/audio';
  import { listModels, resolveModel, type Endpoint } from '../../lib/llm';
  import {
    MAX_TTS_SPEED,
    MIN_CHUNK_CHARS,
    MIN_TTS_SPEED,
    TTS_FORMATS,
    normalizeBaseUrl,
    originPattern,
    type TtsSettings,
    type TtsSettingsErrors,
  } from '../../lib/settings';
  import { TEST_SENTENCE, fetchSpeech, speechBody } from '../../lib/tts';
  import { describeError, isHttpUrl } from './util';

  interface Props {
    form: TtsSettings;
    apiKey: string;
    errors: TtsSettingsErrors;
    /** The Explain base URL field, normalized. */
    explainBaseUrl: string;
    /** The Explain API key field, trimmed. */
    explainApiKey: string;
  }

  let { form = $bindable(), apiKey = $bindable(), errors, explainBaseUrl, explainApiKey }: Props = $props();

  type Status = { state: 'idle' | 'running' | 'ok' | 'error'; text: string };
  const IDLE: Status = { state: 'idle', text: '' };

  let showKey = $state(false);
  let models = $state<string[]>([]);
  let modelsStatus = $state<Status>(IDLE);
  let testStatus = $state<Status>(IDLE);
  let soundStatus = $state<Status>(IDLE);

  const baseUrl = $derived(normalizeBaseUrl(form.baseUrl));

  function endpoint(): Endpoint {
    return { baseUrl, apiKey: apiKey.trim() };
  }

  /** Why the endpoint can't be used yet, or null when it can. */
  async function accessProblem(): Promise<string | null> {
    if (!baseUrl) return 'Enter a base URL first.';
    if (!isHttpUrl(baseUrl)) return 'Enter a valid base URL first.';
    const pattern = originPattern(baseUrl);
    if (!(await browser.permissions.contains({ origins: [pattern] }))) {
      return `No permission to access ${pattern}. Click "Grant access" below.`;
    }
    return null;
  }

  async function refreshModels() {
    modelsStatus = { state: 'running', text: 'Loading models…' };
    try {
      models = await listModels(endpoint());
      modelsStatus = models.length === 0 ? { state: 'error', text: 'The server listed no models.' } : IDLE;
    } catch (err) {
      models = [];
      modelsStatus = { state: 'error', text: describeError(err, baseUrl) };
    }
  }

  /** One-time copy. The model is not copied: a chat model is not a TTS model. */
  function copyFromExplain() {
    form.baseUrl = explainBaseUrl;
    apiKey = explainApiKey;
    void refreshModels();
  }

  async function testConnection() {
    const problem = await accessProblem();
    if (problem) {
      testStatus = { state: 'error', text: problem };
      return;
    }
    testStatus = { state: 'running', text: 'Connecting…' };
    try {
      models = await listModels(endpoint());
      const n = models.length;
      testStatus = { state: 'ok', text: `Connected. Found ${n} model${n === 1 ? '' : 's'}.` };
    } catch (err) {
      testStatus = { state: 'error', text: describeError(err, baseUrl) };
    }
  }

  async function playTestSound() {
    // Created before any await, so the click still counts as a user gesture.
    const audio = new AudioContext();
    try {
      const problem = await accessProblem();
      if (problem) {
        soundStatus = { state: 'error', text: problem };
        return;
      }
      soundStatus = { state: 'running', text: 'Playing test sound…' };
      const ep = endpoint();
      const model = await resolveModel(ep, form.model.trim());
      const { data } = await fetchSpeech(ep, speechBody($state.snapshot(form), model, TEST_SENTENCE));
      await new Promise<void>((resolve, reject) => {
        const queue = new AudioQueue(audio, { onDone: resolve, onError: reject });
        queue.push(data);
        queue.finish(1);
      });
      soundStatus = { state: 'ok', text: 'Played.' };
    } catch (err) {
      soundStatus = { state: 'error', text: describeError(err, baseUrl) };
    } finally {
      void audio.close();
    }
  }
</script>

<section>
  <h2>Read this</h2>
  <p class="hint">Reads highlighted text aloud with a text-to-speech (TTS) model.</p>

  <h3>Endpoint</h3>
  <button type="button" onclick={copyFromExplain}>Copy from Explain endpoint</button>
  <p class="hint">Copies the base URL and API key. Then pick a TTS model below.</p>

  <label for="tts-baseUrl">Base URL</label>
  <input id="tts-baseUrl" type="url" bind:value={form.baseUrl} placeholder="http://localhost:8000/v1" />
  <p class="hint">Leave empty if you don't use Read this. llama.cpp's llama-server has no text-to-speech endpoint.</p>
  {#if errors.baseUrl}<p class="error">{errors.baseUrl}</p>{/if}

  <label for="tts-apiKey">API key</label>
  <div class="row">
    <input
      id="tts-apiKey"
      type={showKey ? 'text' : 'password'}
      bind:value={apiKey}
      placeholder="Leave empty if the server has no key"
      autocomplete="off"
    />
    <button type="button" onclick={() => (showKey = !showKey)}>{showKey ? 'Hide' : 'Show'}</button>
  </div>

  <label for="tts-model">Model</label>
  <div class="row">
    <input id="tts-model" bind:value={form.model} placeholder="Empty: use the server's only model" />
    <button type="button" onclick={refreshModels}>Refresh</button>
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

  <h3>Test</h3>
  <div class="row">
    <button type="button" onclick={testConnection}>Test connection</button>
    <button type="button" onclick={playTestSound} disabled={soundStatus.state === 'running'}>Play test sound</button>
  </div>
  <p class="hint">
    Uses the values on this page, including the voice and audio format below, even before you save. If the test
    sound fails, try another audio format.
  </p>
  {#if testStatus.text}<p class={testStatus.state}>{testStatus.text}</p>{/if}
  {#if soundStatus.text}<p class={soundStatus.state}>{soundStatus.text}</p>{/if}

  <h3>Voice</h3>
  <label for="tts-voice">Voice</label>
  <input id="tts-voice" bind:value={form.voice} placeholder="Empty: the server's default" />
  <p class="hint">
    Voice names depend on the model, for example alloy or af_heart. Some servers need one. If the server rejects
    the voice, its error message often lists the voices it supports.
  </p>

  <label for="tts-speed">Speed ({MIN_TTS_SPEED} to {MAX_TTS_SPEED})</label>
  <input id="tts-speed" type="number" min={MIN_TTS_SPEED} max={MAX_TTS_SPEED} step="0.05" bind:value={form.speed} />
  {#if errors.speed}<p class="error">{errors.speed}</p>{/if}

  <fieldset class="spaced">
    <legend>Audio format</legend>
    <div class="row">
      {#each TTS_FORMATS as format (format)}
        <label class="inline"><input type="radio" bind:group={form.responseFormat} value={format} /> {format}</label>
      {/each}
    </div>
  </fieldset>
  <p class="hint">Use a format your server supports. mp3 works with most.</p>
  {#if errors.responseFormat}<p class="error">{errors.responseFormat}</p>{/if}

  <label for="tts-instructions">Instructions</label>
  <textarea id="tts-instructions" rows="3" bind:value={form.instructions}></textarea>
  <p class="hint">Speaking style, for models that support it. Leave empty otherwise.</p>

  <label for="tts-maxChunkChars">Max characters per request</label>
  <input id="tts-maxChunkChars" type="number" min={MIN_CHUNK_CHARS} step="1" bind:value={form.maxChunkChars} />
  <p class="hint">
    Long selections are split into requests of this size. Lower it if the server says the text is too long.
  </p>
  {#if errors.maxChunkChars}<p class="error">{errors.maxChunkChars}</p>{/if}
</section>
