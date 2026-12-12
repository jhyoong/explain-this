import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TTS_SETTINGS } from '../lib/settings';
import { fetchSpeech, speechBody, speechUrl } from '../lib/tts';

const endpoint = { baseUrl: 'http://localhost:8000/v1', apiKey: 'k' };
const body = speechBody(DEFAULT_TTS_SETTINGS, 'kokoro', 'Hi');

function stubFetch(response: Response | Error) {
  const fn = vi.fn(async (_url: string, _init: RequestInit) => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('speechUrl', () => {
  it('strips a trailing slash', () => {
    expect(speechUrl('http://localhost:8000/v1/')).toBe('http://localhost:8000/v1/audio/speech');
  });
});

describe('speechBody', () => {
  it('leaves out voice and instructions when empty', () => {
    expect(body).toStrictEqual({ model: 'kokoro', input: 'Hi', response_format: 'mp3', speed: 1 });
  });

  it('includes trimmed voice and instructions when set', () => {
    const s = {
      ...DEFAULT_TTS_SETTINGS,
      voice: ' af_heart ',
      instructions: ' Calm ',
      speed: 1.5,
      responseFormat: 'wav' as const,
    };
    expect(speechBody(s, 'kokoro', 'Hi')).toStrictEqual({
      model: 'kokoro',
      input: 'Hi',
      response_format: 'wav',
      speed: 1.5,
      voice: 'af_heart',
      instructions: 'Calm',
    });
  });
});

describe('fetchSpeech', () => {
  it('posts the body as JSON and returns the audio', async () => {
    const fetchFn = stubFetch(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/mpeg' } }));
    const audio = await fetchSpeech(endpoint, body);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('http://localhost:8000/v1/audio/speech');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k');
    expect(JSON.parse(init.body as string)).toEqual(body);
    expect(audio.mimeType).toBe('audio/mpeg');
    expect([...new Uint8Array(audio.data)]).toEqual([1, 2, 3]);
  });

  it('sends no Authorization header without a key', async () => {
    const fetchFn = stubFetch(new Response(new Uint8Array([1]), { headers: { 'content-type': 'audio/wav' } }));
    await fetchSpeech({ ...endpoint, apiKey: '' }, body);
    const init = fetchFn.mock.calls[0]![1];
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('rejects a JSON reply as no audio', async () => {
    stubFetch(new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } }));
    await expect(fetchSpeech(endpoint, body)).rejects.toMatchObject({
      kind: 'bad_audio',
      message: "The server didn't send audio. Check that the model is a TTS model.",
    });
  });

  it('rejects an empty reply as no audio', async () => {
    stubFetch(new Response(new Uint8Array(0), { headers: { 'content-type': 'audio/mpeg' } }));
    await expect(fetchSpeech(endpoint, body)).rejects.toMatchObject({ kind: 'bad_audio' });
  });

  it('maps a 404 to the missing text-to-speech endpoint message', async () => {
    stubFetch(new Response('Not Found', { status: 404 }));
    const err = await fetchSpeech(endpoint, body).catch((e: unknown) => e);
    expect(err).toMatchObject({ kind: 'not_found' });
    expect((err as Error).message).toContain('http://localhost:8000/v1/audio/speech');
  });

  it('names what was sent in a server error', async () => {
    stubFetch(new Response('boom', { status: 500 }));
    const err = await fetchSpeech(endpoint, body).catch((e: unknown) => e);
    expect(err).toMatchObject({ kind: 'tts_server', status: 500 });
    expect((err as Error).message).toContain('Sent: model "kokoro", no voice (server default), audio format mp3.');
  });

  it('reports a network failure as unreachable', async () => {
    stubFetch(new TypeError('Failed to fetch'));
    await expect(fetchSpeech(endpoint, body)).rejects.toMatchObject({ kind: 'unreachable' });
  });
});
