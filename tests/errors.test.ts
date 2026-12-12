import { describe, expect, it } from 'vitest';
import {
  decodeAudioError,
  emptyAnswerError,
  httpError,
  incompleteError,
  noAudioError,
  noTextError,
  notSetUpError,
  permissionError,
  ttsHttpError,
  unreachableError,
} from '../lib/errors';

describe('httpError', () => {
  it('maps 401 to auth', () => {
    const e = httpError(401, 'Unauthorized', 'm');
    expect(e.kind).toBe('auth');
    expect(e.message).toBe('The server rejected the API key. Check it in settings.');
    expect(e.status).toBe(401);
  });

  it('maps 403 to auth', () => {
    expect(httpError(403, '', 'm').kind).toBe('auth');
  });

  it('maps a plain 404 to not_found', () => {
    const e = httpError(404, 'Not Found', 'm');
    expect(e.kind).toBe('not_found');
    expect(e.message).toBe('Endpoint not found. Check the base URL (it usually ends in /v1).');
  });

  it('maps a 404 that mentions the model to model_not_found', () => {
    const e = httpError(404, '{"detail":"Model \'qwen\' not found"}', 'qwen');
    expect(e.kind).toBe('model_not_found');
    expect(e.message).toBe('Model "qwen" not found. Choose one in settings.');
  });

  it('maps a 400 that mentions the model to model_not_found', () => {
    const body = 'Invalid model name passed in model=foo. Call `/v1/models` to view available models.';
    expect(httpError(400, body, 'foo').kind).toBe('model_not_found');
  });

  it('maps a 400 about context length to context_too_long, even when it mentions the model', () => {
    const body = "This model's maximum context length is 8192 tokens. However, you requested 9000 tokens.";
    const e = httpError(400, body, 'm');
    expect(e.kind).toBe('context_too_long');
    expect(e.message).toBe(
      'The request is too long for the model. Lower the context window setting or highlight less.',
    );
  });

  it('maps the llama.cpp context error to context_too_long', () => {
    const body = '{"error":{"message":"the request exceeds the available context size, try increasing it"}}';
    expect(httpError(400, body, 'm').kind).toBe('context_too_long');
  });

  it('maps other errors to server with the status and body', () => {
    const e = httpError(500, 'boom', 'm');
    expect(e.kind).toBe('server');
    expect(e.message).toBe('Server error 500: boom');
  });

  it('maps an unrelated 400 to server', () => {
    expect(httpError(400, 'bad json', 'm').kind).toBe('server');
  });

  it('cuts the body to 300 characters', () => {
    const e = httpError(502, 'x'.repeat(500), 'm');
    expect(e.message).toBe(`Server error 502: ${'x'.repeat(300)}`);
  });
});

describe('other errors', () => {
  it('unreachable names the base URL', () => {
    const e = unreachableError('http://localhost:8080/v1');
    expect(e.kind).toBe('unreachable');
    expect(e.message).toBe("Can't reach http://localhost:8080/v1. Is the server running?");
  });

  it('permission names the origin', () => {
    const e = permissionError('http://192.168.1.5');
    expect(e.kind).toBe('permission');
    expect(e.message).toBe('No permission to access http://192.168.1.5. Open settings to grant it.');
  });

  it('incomplete stream is a server error', () => {
    const e = incompleteError();
    expect(e.kind).toBe('server');
    expect(e.message).toBe('The connection closed before the answer finished.');
  });
});

describe('emptyAnswerError', () => {
  it('returns null while the request is running or after a request error', () => {
    expect(emptyAnswerError('waiting', '', null)).toBeNull();
    expect(emptyAnswerError('streaming', '', null)).toBeNull();
    expect(emptyAnswerError('error', '', null)).toBeNull();
  });

  it('returns null when the answer has text', () => {
    expect(emptyAnswerError('done', 'An answer', 'stop')).toBeNull();
    expect(emptyAnswerError('done', 'A cut answer', 'length')).toBeNull();
    expect(emptyAnswerError('stopped', 'A partial answer', null)).toBeNull();
  });

  it('reports a stop before any answer text', () => {
    expect(emptyAnswerError('stopped', '', null)).toEqual({
      message: 'Stopped before the model wrote an answer.',
      showSettings: false,
    });
  });

  it('tells the user to raise the max answer length when it ran out before any answer text', () => {
    expect(emptyAnswerError('done', '', 'length')).toEqual({
      message:
        'The model used the whole max answer length before writing an answer, often on thinking. ' +
        'Raise "Max answer length" in settings, then retry.',
      showSettings: true,
    });
  });

  it('reports a finished request with only whitespace as the answer', () => {
    expect(emptyAnswerError('done', ' \n', 'stop')).toEqual({
      message: 'The model finished without writing an answer.',
      showSettings: false,
    });
  });
});

describe('ttsHttpError', () => {
  const url = 'http://localhost:8080/v1/audio/speech';
  const kokoro = { model: 'kokoro', response_format: 'mp3' };
  const studio = { model: 'Studio-Speech', voice: 'serena', response_format: 'mp3' };
  const formatHint = (format: string, other: string) =>
    `If the server can't make ${format} audio, choose another audio format in settings, for example ${other}.`;

  it('maps 401 to auth with the chat message', () => {
    expect(ttsHttpError(401, '', kokoro, url)).toMatchObject({
      kind: 'auth',
      message: 'The server rejected the API key. Check it in settings.',
      status: 401,
    });
  });

  it('maps a plain 404 to a missing text-to-speech endpoint', () => {
    expect(ttsHttpError(404, 'Not Found', kokoro, url)).toMatchObject({
      kind: 'not_found',
      message:
        'This server has no text-to-speech endpoint (http://localhost:8080/v1/audio/speech). Check the base URL, or use a server with a TTS model.',
    });
  });

  it('maps a 404 that mentions the model to model_not_found', () => {
    expect(ttsHttpError(404, `{"detail":"Model 'kokoro' not found"}`, kokoro, url)).toMatchObject({
      kind: 'model_not_found',
      message: 'Model "kokoro" not found. Choose a TTS model in settings.',
    });
  });

  it('maps a 400 about length to the chunk size hint', () => {
    expect(ttsHttpError(400, 'Input text is too long', kokoro, url)).toMatchObject({
      kind: 'context_too_long',
      message: 'The text is too long for the TTS model. Lower "Max characters per request" in settings.',
    });
  });

  it('maps an unsupported format 400 to a server error with what was sent and a format hint', () => {
    const sent = { model: 'kokoro', response_format: 'aac' };
    expect(ttsHttpError(400, 'Unsupported response_format: aac', sent, url)).toMatchObject({
      kind: 'tts_server',
      message:
        'Server error 400: Unsupported response_format: aac. ' +
        'Sent: model "kokoro", no voice (server default), audio format aac. ' +
        formatHint('aac', 'wav'),
    });
  });

  it('shows the LiteLLM 500 message, what was sent and a format hint', () => {
    const body = JSON.stringify({
      error: {
        message:
          "litellm.InternalServerError: InternalServerError: OpenAIException - No module named 'soundfile' " +
          "LiteLLM: model group 'Studio-Speech' failed with the error above. No fallback was attempted.",
        type: null,
        param: null,
        code: '500',
      },
    });
    expect(ttsHttpError(500, body, studio, url)).toMatchObject({
      kind: 'tts_server',
      status: 500,
      message:
        "Server error 500: litellm.InternalServerError: InternalServerError: OpenAIException - No module named 'soundfile' " +
        "LiteLLM: model group 'Studio-Speech' failed with the error above. No fallback was attempted. " +
        'Sent: model "Studio-Speech", voice "serena", audio format mp3. ' +
        formatHint('mp3', 'wav'),
    });
  });

  it('suggests mp3 when wav was sent', () => {
    const e = ttsHttpError(500, 'boom', { ...studio, response_format: 'wav' }, url);
    expect(e.message).toBe(
      'Server error 500: boom. Sent: model "Studio-Speech", voice "serena", audio format wav. ' +
        formatHint('wav', 'mp3'),
    );
  });

  it('handles an empty body and an empty model', () => {
    const e = ttsHttpError(503, '', { model: '', response_format: 'mp3' }, url);
    expect(e.message).toBe(
      'Server error 503. Sent: model (empty), no voice (server default), audio format mp3. ' + formatHint('mp3', 'wav'),
    );
  });

  it('cuts a long server message to 300 characters', () => {
    const e = ttsHttpError(502, 'x'.repeat(500), studio, url);
    expect(e.message.startsWith(`Server error 502: ${'x'.repeat(300)}… Sent:`)).toBe(true);
  });

  // LiteLLM adds "Received Model Group=..." to every error, so "model" alone means nothing.
  const litellm = (message: string) =>
    JSON.stringify({
      error: {
        message: `litellm.BadRequestError: OpenAIException - ${message}\nReceived Model Group=Studio-Speech\nAvailable Model Group Fallbacks=None`,
        type: null,
        param: null,
        code: '400',
      },
    });

  it('maps a voice 400 to bad_voice, names the voice and shows the server message', () => {
    const body = litellm("Unknown voice 'alloy'. The upstream supports exactly: serena, vivian, ryan");
    const e = ttsHttpError(400, body, { ...studio, voice: 'alloy' }, url);
    expect(e.kind).toBe('bad_voice');
    expect(e.message).toContain(
      'The server rejected the voice "alloy". Set "Voice" in settings to one the model supports. Server said: ',
    );
    expect(e.message).toContain("Unknown voice 'alloy'. The upstream supports exactly: serena, vivian, ryan");
  });

  it('says when no voice was set in a voice error', () => {
    const e = ttsHttpError(400, litellm('voice is required'), kokoro, url);
    expect(e.message).toContain(
      'The server rejected the voice. No voice is set, so the request left it out. Set "Voice" in settings',
    );
  });

  it('does not call an unrelated LiteLLM 400 a missing model', () => {
    const e = ttsHttpError(400, litellm('speed must be at most 2.0'), studio, url);
    expect(e.kind).toBe('tts_server');
    expect(e.message).toContain('Server error 400: litellm.BadRequestError: OpenAIException - speed must be at most 2.0');
  });

  it('maps the LiteLLM missing model 400 to model_not_found', () => {
    const body = litellm('Invalid model name passed in model=Studio-Speech. Call `/v1/models` to view available models.');
    expect(ttsHttpError(400, body, studio, url).kind).toBe('model_not_found');
  });

  it('maps the OpenAI missing model 404 to model_not_found', () => {
    const body = '{"error":{"message":"The model `tts-2` does not exist or you do not have access to it.","code":"model_not_found"}}';
    expect(ttsHttpError(404, body, { model: 'tts-2', response_format: 'mp3' }, url).kind).toBe('model_not_found');
  });
});

describe('Read this errors', () => {
  it('has the spec messages', () => {
    expect(notSetUpError()).toMatchObject({
      kind: 'not_set_up',
      message: "Read this isn't set up yet. Open settings to add a text-to-speech endpoint.",
    });
    expect(noAudioError()).toMatchObject({
      kind: 'bad_audio',
      message: "The server didn't send audio. Check that the model is a TTS model.",
    });
    expect(decodeAudioError()).toMatchObject({
      kind: 'bad_audio',
      message: "Couldn't play the audio the server sent. Try another audio format in settings.",
    });
    expect(noTextError()).toMatchObject({ kind: 'server', message: 'There is no text to read in the selection.' });
  });
});
