import { describe, expect, it } from 'vitest';
import { isExplainMessage, isPortRequest, newRequestId } from '../lib/messages';

describe('isPortRequest', () => {
  it('accepts a start request with valid messages', () => {
    const msg = { type: 'start', requestId: 'r1', messages: [{ role: 'user', content: 'hi' }] };
    expect(isPortRequest(msg)).toBe(true);
  });

  it('rejects a start request with an unknown role', () => {
    const msg = { type: 'start', requestId: 'r1', messages: [{ role: 'tool', content: 'hi' }] };
    expect(isPortRequest(msg)).toBe(false);
  });

  it('rejects a start request with non-string content', () => {
    const msg = { type: 'start', requestId: 'r1', messages: [{ role: 'user', content: { url: 'x' } }] };
    expect(isPortRequest(msg)).toBe(false);
  });

  it('rejects a start request with no messages', () => {
    expect(isPortRequest({ type: 'start', requestId: 'r1', messages: [] })).toBe(false);
  });

  it('accepts stop and ping', () => {
    expect(isPortRequest({ type: 'stop', requestId: 'r1' })).toBe(true);
    expect(isPortRequest({ type: 'ping' })).toBe(true);
  });

  it('rejects unknown types', () => {
    expect(isPortRequest({ type: 'fetch', url: 'http://evil' })).toBe(false);
    expect(isPortRequest(null)).toBe(false);
  });
});

describe('isExplainMessage', () => {
  it('accepts a valid explain message', () => {
    expect(isExplainMessage({ type: 'explain', requestId: 'r', selectionText: 'x' })).toBe(true);
  });

  it('rejects a message without selectionText', () => {
    expect(isExplainMessage({ type: 'explain', requestId: 'r' })).toBe(false);
  });
});

describe('newRequestId', () => {
  it('works without crypto.randomUUID, which is missing on http:// pages', () => {
    const original = crypto.randomUUID;
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true });
    try {
      const a = newRequestId();
      const b = newRequestId();
      expect(a).toMatch(/^[0-9a-f]{32}$/);
      expect(a).not.toBe(b);
    } finally {
      Object.defineProperty(crypto, 'randomUUID', { value: original, configurable: true });
    }
  });
});
