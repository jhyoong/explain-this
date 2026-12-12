import { abortedError, incompleteError, noAudioError, ttsHttpError } from './errors';
import { request, type Endpoint } from './llm';
import { normalizeBaseUrl, type TtsFormat, type TtsSettings } from './settings';

/** Played by "Play test sound" on the Options page. */
export const TEST_SENTENCE = 'This is how Read this will sound.';

export function speechUrl(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl)}/audio/speech`;
}

export interface SpeechBody {
  model: string;
  input: string;
  response_format: TtsFormat;
  speed: number;
  voice?: string;
  instructions?: string;
}

/** The request body. voice and instructions are sent only when set. */
export function speechBody(settings: TtsSettings, model: string, input: string): SpeechBody {
  const body: SpeechBody = { model, input, response_format: settings.responseFormat, speed: settings.speed };
  const voice = settings.voice.trim();
  const instructions = settings.instructions.trim();
  if (voice) body.voice = voice;
  if (instructions) body.instructions = instructions;
  return body;
}

export interface SpeechAudio {
  data: ArrayBuffer;
  mimeType: string;
}

/** POST /audio/speech and return the audio. Throws LlmError. */
export async function fetchSpeech(endpoint: Endpoint, body: SpeechBody, signal?: AbortSignal): Promise<SpeechAudio> {
  const url = speechUrl(endpoint.baseUrl);
  const res = await request(
    endpoint,
    url,
    { method: 'POST', signal, body: JSON.stringify(body) },
    body.model,
    (status, text, model) => ttsHttpError(status, text, model, url),
  );
  const mimeType = res.headers.get('content-type') ?? '';
  if (mimeType.includes('json')) throw noAudioError();
  let data: ArrayBuffer;
  try {
    data = await res.arrayBuffer();
  } catch {
    if (signal?.aborted) throw abortedError();
    throw incompleteError();
  }
  if (data.byteLength === 0) throw noAudioError();
  return { data, mimeType };
}
