import { browser } from 'wxt/browser';
import { DEFAULT_SYSTEM_PROMPT } from './prompt';

export type ContextMode = 'full' | 'main';
export type ShowReasoning = 'collapsed' | 'hidden';

/** Everything except the API key, which is stored under its own key. */
export interface Settings {
  baseUrl: string;
  model: string;
  contextMode: ContextMode;
  contextWindow: number;
  maxAnswerTokens: number;
  temperature: number;
  systemPrompt: string;
  showReasoning: ShowReasoning;
}

export type SettingsErrors = Partial<Record<keyof Settings, string>>;

export const MIN_CONTEXT_WINDOW = 1024;
/** The answer length must leave at least this many tokens for the request. */
export const MIN_CONTEXT_ROOM = 1024;

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: 'http://localhost:8080/v1',
  model: '',
  contextMode: 'full',
  contextWindow: 8192,
  maxAnswerTokens: 1024,
  temperature: 0.3,
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  showReasoning: 'collapsed',
};

export const PRESETS = [
  { name: 'oMLX', baseUrl: 'http://localhost:8000/v1' },
  { name: 'LiteLLM', baseUrl: 'http://localhost:4000/v1' },
  { name: 'llama.cpp', baseUrl: 'http://localhost:8080/v1' },
] as const;

/** Hosts covered by the manifest's host_permissions (http only, any port). */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);
export const LOCAL_ORIGIN_PATTERNS = ['http://localhost/*', 'http://127.0.0.1/*'];

export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

export function isLocalUrl(url: string): boolean {
  const parsed = parseUrl(url);
  return parsed !== null && parsed.protocol === 'http:' && LOCAL_HOSTS.has(parsed.hostname);
}

/** Match pattern for a URL's origin, without the port. */
export function originPattern(url: string): string {
  const parsed = new URL(url);
  return `${parsed.protocol}//${parsed.hostname}/*`;
}

export function validateSettings(s: Settings): SettingsErrors {
  const errors: SettingsErrors = {};

  const url = parseUrl(s.baseUrl);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    errors.baseUrl = 'Enter a full http:// or https:// URL, for example http://localhost:8080/v1';
  }

  if (!Number.isInteger(s.contextWindow) || s.contextWindow < MIN_CONTEXT_WINDOW) {
    errors.contextWindow = `Must be a whole number of at least ${MIN_CONTEXT_WINDOW}.`;
  }

  if (!Number.isInteger(s.maxAnswerTokens) || s.maxAnswerTokens < 1) {
    errors.maxAnswerTokens = 'Must be a whole number of at least 1.';
  } else if (!errors.contextWindow && s.contextWindow - s.maxAnswerTokens < MIN_CONTEXT_ROOM) {
    errors.maxAnswerTokens = `Must leave at least ${MIN_CONTEXT_ROOM} tokens of the context window for the page.`;
  }

  if (!Number.isFinite(s.temperature) || s.temperature < 0 || s.temperature > 2) {
    errors.temperature = 'Must be between 0 and 2.';
  }

  return errors;
}

/** Merge stored values over the defaults, keeping only known keys of the right type. */
function mergeKnownKeys<T extends object>(defaults: T, stored: unknown): T {
  const result: T = { ...defaults };
  if (!stored || typeof stored !== 'object') return result;
  const record = stored as Record<string, unknown>;
  for (const key of Object.keys(defaults) as (keyof T & string)[]) {
    if (typeof record[key] === typeof defaults[key]) {
      (result as Record<string, unknown>)[key] = record[key];
    }
  }
  return result;
}

export function withDefaults(stored: unknown): Settings {
  return mergeKnownKeys(DEFAULT_SETTINGS, stored);
}

// Read this (text to speech). Stored apart from the Explain settings.

export type TtsFormat = 'mp3' | 'wav' | 'opus' | 'aac' | 'flac';
/** pcm is left out: it has no header, so the browser can't decode it. */
export const TTS_FORMATS: readonly TtsFormat[] = ['mp3', 'wav', 'opus', 'aac', 'flac'];

export interface TtsSettings {
  /** Empty means Read this is not set up. */
  baseUrl: string;
  model: string;
  /** Empty: left out of the request, so the server's default voice is used. */
  voice: string;
  speed: number;
  responseFormat: TtsFormat;
  /** Sent only when set. */
  instructions: string;
  /** Long selections are split into requests of at most this many characters. */
  maxChunkChars: number;
}

export type TtsSettingsErrors = Partial<Record<keyof TtsSettings, string>>;

export const MIN_TTS_SPEED = 0.25;
export const MAX_TTS_SPEED = 4;
export const MIN_CHUNK_CHARS = 100;

export const DEFAULT_TTS_SETTINGS: TtsSettings = {
  baseUrl: '',
  model: '',
  voice: '',
  speed: 1,
  responseFormat: 'mp3',
  instructions: '',
  maxChunkChars: 400,
};

export function validateTtsSettings(s: TtsSettings): TtsSettingsErrors {
  const errors: TtsSettingsErrors = {};

  if (s.baseUrl.trim()) {
    const url = parseUrl(s.baseUrl.trim());
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
      errors.baseUrl = 'Leave empty, or enter a full http:// or https:// URL, for example http://localhost:8000/v1';
    }
  }

  if (!Number.isFinite(s.speed) || s.speed < MIN_TTS_SPEED || s.speed > MAX_TTS_SPEED) {
    errors.speed = `Must be between ${MIN_TTS_SPEED} and ${MAX_TTS_SPEED}.`;
  }

  if (!TTS_FORMATS.includes(s.responseFormat)) {
    errors.responseFormat = 'Choose mp3, wav, opus, aac or flac.';
  }

  if (!Number.isInteger(s.maxChunkChars) || s.maxChunkChars < MIN_CHUNK_CHARS) {
    errors.maxChunkChars = `Must be a whole number of at least ${MIN_CHUNK_CHARS}.`;
  }

  return errors;
}

export function ttsWithDefaults(stored: unknown): TtsSettings {
  const result = mergeKnownKeys(DEFAULT_TTS_SETTINGS, stored);
  if (!TTS_FORMATS.includes(result.responseFormat)) result.responseFormat = DEFAULT_TTS_SETTINGS.responseFormat;
  return result;
}

// Panel position and size. Saved separately and not shown as settings.

export interface PanelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const MIN_PANEL_WIDTH = 300;
export const MIN_PANEL_HEIGHT = 240;
const PANEL_MARGIN = 16;

export function defaultRect(viewportWidth: number, viewportHeight: number): PanelRect {
  const width = 420;
  const height = 560;
  return clampRect(
    { left: viewportWidth - width - PANEL_MARGIN, top: viewportHeight - height - PANEL_MARGIN, width, height },
    viewportWidth,
    viewportHeight,
  );
}

/** Keep the panel inside the viewport, shrinking it if the viewport is smaller. */
export function clampRect(rect: PanelRect, viewportWidth: number, viewportHeight: number): PanelRect {
  const width = Math.min(Math.max(rect.width, MIN_PANEL_WIDTH), viewportWidth);
  const height = Math.min(Math.max(rect.height, MIN_PANEL_HEIGHT), viewportHeight);
  return {
    left: Math.max(0, Math.min(rect.left, viewportWidth - width)),
    top: Math.max(0, Math.min(rect.top, viewportHeight - height)),
    width,
    height,
  };
}

interface ViewportDocument {
  compatMode: string;
  documentElement: { clientWidth: number; clientHeight: number };
}

/**
 * Viewport width and height. The root element's size leaves out scroll bars,
 * but on a page with no doctype (quirks mode, compatMode "BackCompat") it is
 * the content size, which can be far taller than the window. There the
 * window's inner size is used, which includes scroll bars but is always defined.
 */
export function viewportSize(
  doc: ViewportDocument,
  win: { innerWidth: number; innerHeight: number },
): [number, number] {
  if (doc.compatMode === 'BackCompat') return [win.innerWidth, win.innerHeight];
  return [doc.documentElement.clientWidth, doc.documentElement.clientHeight];
}

// Storage. Settings and the API key live under separate keys so code that
// only needs settings (the panel) never reads the key.

const SETTINGS_KEY = 'settings';
const API_KEY_KEY = 'apiKey';

export async function loadSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  return withDefaults(stored[SETTINGS_KEY]);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await browser.storage.local.set({ [SETTINGS_KEY]: settings });
}

export async function loadApiKey(): Promise<string> {
  const stored = await browser.storage.local.get(API_KEY_KEY);
  const value = stored[API_KEY_KEY];
  return typeof value === 'string' ? value : '';
}

export async function saveApiKey(apiKey: string): Promise<void> {
  await browser.storage.local.set({ [API_KEY_KEY]: apiKey.trim() });
}

const TTS_SETTINGS_KEY = 'ttsSettings';
const TTS_API_KEY_KEY = 'ttsApiKey';

export async function loadTtsSettings(): Promise<TtsSettings> {
  const stored = await browser.storage.local.get(TTS_SETTINGS_KEY);
  return ttsWithDefaults(stored[TTS_SETTINGS_KEY]);
}

export async function saveTtsSettings(settings: TtsSettings): Promise<void> {
  await browser.storage.local.set({ [TTS_SETTINGS_KEY]: settings });
}

export async function loadTtsApiKey(): Promise<string> {
  const stored = await browser.storage.local.get(TTS_API_KEY_KEY);
  const value = stored[TTS_API_KEY_KEY];
  return typeof value === 'string' ? value : '';
}

export async function saveTtsApiKey(apiKey: string): Promise<void> {
  await browser.storage.local.set({ [TTS_API_KEY_KEY]: apiKey.trim() });
}

const PANEL_RECT_KEY = 'panelRect';

export async function loadPanelRect(): Promise<PanelRect | null> {
  const stored = (await browser.storage.local.get(PANEL_RECT_KEY))[PANEL_RECT_KEY] as Partial<PanelRect> | undefined;
  if (!stored) return null;
  const { left, top, width, height } = stored;
  if ([left, top, width, height].every((n) => typeof n === 'number' && Number.isFinite(n))) {
    return { left: left!, top: top!, width: width!, height: height! };
  }
  return null;
}

export async function savePanelRect(rect: PanelRect): Promise<void> {
  await browser.storage.local.set({ [PANEL_RECT_KEY]: rect });
}
