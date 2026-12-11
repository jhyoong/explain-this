import { abortedError, httpError, LlmError, unreachableError } from './errors';
import { normalizeBaseUrl } from './settings';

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
    throw httpError(res.status, body, model);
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
export async function resolveModel(endpoint: Endpoint, model: string): Promise<string> {
  if (model) return model;
  try {
    const models = await listModels(endpoint);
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
