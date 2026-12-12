import type { ErrorKind } from './errors';

export const MENU_ID = 'explain-this';
export const READ_MENU_ID = 'read-this';
export const PORT_NAME = 'llm';
export const TTS_PORT_NAME = 'tts';
export const PANEL_SCRIPT = '/content-scripts/panel.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

// Background to tab (tabs.sendMessage). The panel replies { ok: true }.
export interface ExplainMessage {
  type: 'explain';
  requestId: string;
  selectionText: string;
}

// Background to tab, for "Read this". Acknowledged with ExplainAck too.
export interface ReadMessage {
  type: 'read';
  requestId: string;
  selectionText: string;
}

export interface ExplainAck {
  ok: true;
}

// Panel to background (runtime.sendMessage). Content scripts can't open the options page.
export interface OpenOptionsMessage {
  type: 'openOptions';
}

// Port "llm", panel to background.
export type PortRequest =
  | { type: 'start'; requestId: string; messages: ChatMessage[] }
  | { type: 'stop'; requestId: string }
  | { type: 'ping' };

// Port "llm", background to panel.
export type PortResponse =
  | { type: 'delta'; requestId: string; content?: string; reasoning?: string }
  | { type: 'done'; requestId: string; finishReason: string | null }
  | { type: 'error'; requestId: string; kind: ErrorKind; message: string; status?: number };

// Port "tts", reader to background.
export type TtsPortRequest =
  | { type: 'start'; requestId: string; text: string }
  | { type: 'stop'; requestId: string }
  | { type: 'ping' };

// Port "tts", background to reader. Audio data is base64: Chrome sends messages as JSON.
export type TtsPortResponse =
  | { type: 'audio'; requestId: string; index: number; data: string; mimeType: string }
  | { type: 'done'; requestId: string; chunks: number }
  | { type: 'error'; requestId: string; kind: ErrorKind; message: string; status?: number };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isExplainMessage(value: unknown): value is ExplainMessage {
  return (
    isObject(value) &&
    value.type === 'explain' &&
    typeof value.requestId === 'string' &&
    typeof value.selectionText === 'string'
  );
}

export function isReadMessage(value: unknown): value is ReadMessage {
  return (
    isObject(value) &&
    value.type === 'read' &&
    typeof value.requestId === 'string' &&
    typeof value.selectionText === 'string'
  );
}

export function isOpenOptionsMessage(value: unknown): value is OpenOptionsMessage {
  return isObject(value) && value.type === 'openOptions';
}

const ROLES = new Set(['system', 'user', 'assistant']);

function isChatMessage(value: unknown): value is ChatMessage {
  return isObject(value) && typeof value.role === 'string' && ROLES.has(value.role) && typeof value.content === 'string';
}

export function isPortRequest(value: unknown): value is PortRequest {
  if (!isObject(value)) return false;
  switch (value.type) {
    case 'start':
      return (
        typeof value.requestId === 'string' &&
        Array.isArray(value.messages) &&
        value.messages.length > 0 &&
        value.messages.every(isChatMessage)
      );
    case 'stop':
      return typeof value.requestId === 'string';
    case 'ping':
      return true;
    default:
      return false;
  }
}

export function isTtsPortRequest(value: unknown): value is TtsPortRequest {
  if (!isObject(value)) return false;
  switch (value.type) {
    case 'start':
      // Empty text is allowed, so the background can answer that there is nothing to read.
      return typeof value.requestId === 'string' && typeof value.text === 'string';
    case 'stop':
      return typeof value.requestId === 'string';
    case 'ping':
      return true;
    default:
      return false;
  }
}

/** A random id. crypto.randomUUID is missing in content scripts on http:// pages; getRandomValues is not. */
export function newRequestId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
