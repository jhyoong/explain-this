import { abortedError, httpError, incompleteError, LlmError, unreachableError } from './errors';
import type { ChatMessage } from './messages';
import { normalizeBaseUrl } from './settings';
import { parseCompletion, SSEDecoder, type StreamDelta } from './sse';
import { ThinkSplitter } from './think';

export interface Endpoint {
  baseUrl: string;
  apiKey: string;
}

export function chatUrl(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl)}/chat/completions`;
}

function modelsUrl(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl)}/models`;
}

export function parseModelList(json: unknown): string[] {
  const data = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  return data
    .map((entry) => (entry as { id?: unknown } | null)?.id)
    .filter((id): id is string => typeof id === 'string');
}

function headers(apiKey: string): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) h.Authorization = `Bearer ${apiKey}`;
  return h;
}

/** fetch that turns network failures, aborts and HTTP errors into LlmError. */
export async function request(
  endpoint: Endpoint,
  url: string,
  init: RequestInit,
  model: string,
  toError: (status: number, body: string, model: string) => LlmError = httpError,
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: headers(endpoint.apiKey) });
  } catch (err) {
    if (init.signal?.aborted) throw abortedError();
    throw unreachableError(normalizeBaseUrl(endpoint.baseUrl));
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw toError(res.status, body, model);
  }
  return res;
}

export async function listModels(endpoint: Endpoint, signal?: AbortSignal): Promise<string[]> {
  const res = await request(endpoint, modelsUrl(endpoint.baseUrl), { method: 'GET', signal }, '');
  try {
    return parseModelList(await res.json());
  } catch {
    throw new LlmError('server', 'The server sent a model list that is not valid JSON.');
  }
}

/** The configured model, or the only model the server lists when none is configured. */
export async function resolveModel(endpoint: Endpoint, model: string, signal?: AbortSignal): Promise<string> {
  if (model) return model;
  try {
    const models = await listModels(endpoint, signal);
    return models.length === 1 ? (models[0] ?? '') : '';
  } catch {
    // The chat request that follows reports the real problem.
    return '';
  }
}

/** A short non-streaming completion, for the Options page's connection test. */
export async function sendTestMessage(endpoint: Endpoint, model: string): Promise<string> {
  const res = await request(
    endpoint,
    chatUrl(endpoint.baseUrl),
    {
      method: 'POST',
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
        max_tokens: 16,
        stream: false,
      }),
    },
    model,
  );
  const json = (await res.json()) as {
    choices?: { message?: { content?: string; reasoning_content?: string; reasoning?: string } }[];
  };
  const message = json.choices?.[0]?.message;
  return message?.content || message?.reasoning_content || message?.reasoning || '';
}

export interface ChatRequest {
  endpoint: Endpoint;
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature: number;
  signal: AbortSignal;
  onDelta: (delta: { content?: string; reasoning?: string }) => void;
}

function streamError(message: string): LlmError {
  return new LlmError('server', `Server error: ${message.slice(0, 300)}`);
}

/**
 * POST /chat/completions with stream: true and pass content and reasoning to
 * onDelta as they arrive. Resolves with the finish reason. Throws LlmError.
 */
export async function streamChat(req: ChatRequest): Promise<{ finishReason: string | null }> {
  const { endpoint, model, signal, onDelta } = req;
  const res = await request(
    endpoint,
    chatUrl(endpoint.baseUrl),
    {
      method: 'POST',
      signal,
      // No extra fields such as stream_options, to stay compatible with every server.
      body: JSON.stringify({
        model,
        messages: req.messages,
        stream: true,
        max_tokens: req.maxTokens,
        temperature: req.temperature,
      }),
    },
    model,
  );

  const think = new ThinkSplitter();
  const emit = (delta: StreamDelta) => {
    let content = '';
    let reasoning = delta.reasoning ?? '';
    if (delta.content) {
      const split = think.push(delta.content);
      content = split.content;
      reasoning += split.reasoning;
    }
    if (content || reasoning) onDelta({ content: content || undefined, reasoning: reasoning || undefined });
  };
  const flushThink = () => {
    const rest = think.flush();
    if (rest.content || rest.reasoning) {
      onDelta({ content: rest.content || undefined, reasoning: rest.reasoning || undefined });
    }
  };

  // The server ignored streaming and sent the whole answer at once.
  if ((res.headers.get('content-type') ?? '').includes('application/json')) {
    let delta: StreamDelta;
    try {
      delta = parseCompletion(await res.json());
    } catch {
      if (signal.aborted) throw abortedError();
      throw new LlmError('server', 'The server sent a response that is not valid JSON.');
    }
    if (delta.error) throw streamError(delta.error);
    emit(delta);
    flushThink();
    return { finishReason: delta.finishReason ?? null };
  }

  if (!res.body) throw incompleteError();
  const decoder = new SSEDecoder();
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let finishReason: string | null = null;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      for (const delta of done ? decoder.end() : decoder.push(value)) {
        if (delta.error) throw streamError(delta.error);
        emit(delta);
        if (delta.finishReason) finishReason = delta.finishReason;
      }
      if (done || decoder.done) break;
    }
  } catch (err) {
    if (signal.aborted) throw abortedError();
    if (err instanceof LlmError) throw err;
    throw incompleteError();
  } finally {
    reader.cancel().catch(() => {});
  }
  flushThink();
  if (!decoder.done && finishReason === null) throw incompleteError();
  return { finishReason };
}
