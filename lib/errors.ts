export type ErrorKind =
  | 'unreachable'
  | 'auth'
  | 'not_found'
  | 'model_not_found'
  | 'context_too_long'
  | 'permission'
  | 'server'
  | 'aborted'
  | 'not_set_up'
  | 'bad_audio'
  | 'bad_voice'
  | 'tts_server';

/** An error with a kind and a message that can be shown to the user as is. */
export class LlmError extends Error {
  constructor(
    public kind: ErrorKind,
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

const CONTEXT_RE = /context|token|length/i;
const MODEL_RE = /model/i;

export function httpError(status: number, body: string, model: string): LlmError {
  if (status === 401 || status === 403) {
    return new LlmError('auth', 'The server rejected the API key. Check it in settings.', status);
  }
  if (status === 400 && CONTEXT_RE.test(body)) {
    return new LlmError(
      'context_too_long',
      'The request is too long for the model. Lower the context window setting or highlight less.',
      status,
    );
  }
  if ((status === 400 || status === 404) && MODEL_RE.test(body)) {
    return new LlmError('model_not_found', `Model "${model}" not found. Choose one in settings.`, status);
  }
  if (status === 404) {
    return new LlmError('not_found', 'Endpoint not found. Check the base URL (it usually ends in /v1).', status);
  }
  return new LlmError('server', `Server error ${status}: ${body.slice(0, 300)}`, status);
}

const TTS_LENGTH_RE = /too long|length|characters|tokens/i;
const TTS_VOICE_RE = /voice|speaker/i;
// Only a message that says the model is missing. A bare "model" is not enough:
// LiteLLM adds "Received Model Group=..." to every error.
const TTS_MODEL_MISSING_RE =
  /model_not_found|(invalid|unknown|no such) model|model\b[^.]*\b(not found|does not exist|not available)/i;

/** The message inside a JSON error body, or the body itself. */
function serverMessage(body: string): string {
  try {
    const json = JSON.parse(body) as { error?: unknown; detail?: unknown; message?: unknown } | null;
    const error = json?.error as { message?: unknown } | string | undefined;
    const message = typeof error === 'string' ? error : (error?.message ?? json?.detail ?? json?.message);
    if (typeof message === 'string' && message.trim()) return message.trim();
  } catch {
    // Not JSON.
  }
  return body.trim();
}

const MAX_DETAIL_CHARS = 300;

/** The server message as a sentence: cut to MAX_DETAIL_CHARS, ending in a stop. */
function asSentence(message: string): string {
  if (message.length > MAX_DETAIL_CHARS) return `${message.slice(0, MAX_DETAIL_CHARS)}…`;
  return /[.!?…]$/.test(message) ? message : `${message}.`;
}

/** The parts of the speech request that are named in error messages. */
export interface SentSpeech {
  model: string;
  voice?: string;
  response_format: string;
}

function describeSent(sent: SentSpeech): string {
  const model = sent.model ? `model "${sent.model}"` : 'model (empty)';
  const voice = sent.voice ? `voice "${sent.voice}"` : 'no voice (server default)';
  return `Sent: ${model}, ${voice}, audio format ${sent.response_format}.`;
}

function formatHint(format: string): string {
  const other = format === 'wav' ? 'mp3' : 'wav';
  return `If the server can't make ${format} audio, choose another audio format in settings, for example ${other}.`;
}

/** Like httpError, with wording for text-to-speech requests. */
export function ttsHttpError(status: number, body: string, sent: SentSpeech, speechUrl: string): LlmError {
  const { model } = sent;
  if (status === 401 || status === 403) {
    return new LlmError('auth', 'The server rejected the API key. Check it in settings.', status);
  }
  if (status === 400 && TTS_LENGTH_RE.test(body)) {
    return new LlmError(
      'context_too_long',
      'The text is too long for the TTS model. Lower "Max characters per request" in settings.',
      status,
    );
  }
  const detail = serverMessage(body);
  if ((status === 400 || status === 422) && TTS_VOICE_RE.test(body)) {
    const rejected = sent.voice
      ? `The server rejected the voice "${sent.voice}".`
      : 'The server rejected the voice. No voice is set, so the request left it out.';
    return new LlmError(
      'bad_voice',
      `${rejected} Set "Voice" in settings to one the model supports. Server said: ${detail.slice(0, MAX_DETAIL_CHARS)}`,
      status,
    );
  }
  if ((status === 400 || status === 404) && TTS_MODEL_MISSING_RE.test(body)) {
    return new LlmError('model_not_found', `Model "${model}" not found. Choose a TTS model in settings.`, status);
  }
  if (status === 404) {
    return new LlmError(
      'not_found',
      `This server has no text-to-speech endpoint (${speechUrl}). Check the base URL, or use a server with a TTS model.`,
      status,
    );
  }
  const said = detail ? `Server error ${status}: ${asSentence(detail)}` : `Server error ${status}.`;
  return new LlmError('tts_server', `${said} ${describeSent(sent)} ${formatHint(sent.response_format)}`, status);
}

export function notSetUpError(): LlmError {
  return new LlmError('not_set_up', "Read this isn't set up yet. Open settings to add a text-to-speech endpoint.");
}

export function noAudioError(): LlmError {
  return new LlmError('bad_audio', "The server didn't send audio. Check that the model is a TTS model.");
}

export function decodeAudioError(): LlmError {
  return new LlmError('bad_audio', "Couldn't play the audio the server sent. Try another audio format in settings.");
}

export function noTextError(): LlmError {
  return new LlmError('server', 'There is no text to read in the selection.');
}

export function unreachableError(baseUrl: string): LlmError {
  return new LlmError('unreachable', `Can't reach ${baseUrl}. Is the server running?`);
}

export function permissionError(origin: string): LlmError {
  return new LlmError('permission', `No permission to access ${origin}. Open settings to grant it.`);
}

export function incompleteError(): LlmError {
  return new LlmError('server', 'The connection closed before the answer finished.');
}

export function abortedError(): LlmError {
  return new LlmError('aborted', 'Stopped.');
}

export interface EmptyAnswerError {
  message: string;
  /** Show "Open settings" next to "Retry", which is always shown. */
  showSettings: boolean;
}

/**
 * The error to show when an exchange ended (done or stopped) with no answer
 * text, so the user can retry. Null while it runs, after a request error, or
 * when there is answer text.
 */
export function emptyAnswerError(state: string, answer: string, finishReason: string | null): EmptyAnswerError | null {
  if ((state !== 'done' && state !== 'stopped') || answer.trim()) return null;
  if (state === 'stopped') return { message: 'Stopped before the model wrote an answer.', showSettings: false };
  if (finishReason === 'length') {
    return {
      message:
        'The model used the whole max answer length before writing an answer, often on thinking. ' +
        'Raise "Max answer length" in settings, then retry.',
      showSettings: true,
    };
  }
  return { message: 'The model finished without writing an answer.', showSettings: false };
}
