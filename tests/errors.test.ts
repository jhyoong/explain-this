import { describe, expect, it } from 'vitest';
import { emptyAnswerError, httpError, incompleteError, permissionError, unreachableError } from '../lib/errors';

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
