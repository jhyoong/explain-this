import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  MIN_PANEL_HEIGHT,
  MIN_PANEL_WIDTH,
  clampRect,
  defaultRect,
  isLocalUrl,
  normalizeBaseUrl,
  originPattern,
  validateSettings,
  viewportSize,
  withDefaults,
} from '../lib/settings';

describe('validateSettings', () => {
  it('accepts the defaults', () => {
    expect(validateSettings(DEFAULT_SETTINGS)).toEqual({});
  });

  it('rejects a base URL that does not parse', () => {
    const errors = validateSettings({ ...DEFAULT_SETTINGS, baseUrl: 'not a url' });
    expect(errors.baseUrl).toBeDefined();
  });

  it('rejects a base URL that is not http or https', () => {
    const errors = validateSettings({ ...DEFAULT_SETTINGS, baseUrl: 'ftp://localhost/v1' });
    expect(errors.baseUrl).toBeDefined();
  });

  it('rejects a context window under 1024', () => {
    const errors = validateSettings({ ...DEFAULT_SETTINGS, contextWindow: 1000, maxAnswerTokens: 10 });
    expect(errors.contextWindow).toBeDefined();
  });

  it('rejects a context window that is not a whole number', () => {
    const errors = validateSettings({ ...DEFAULT_SETTINGS, contextWindow: 4096.5 });
    expect(errors.contextWindow).toBeDefined();
  });

  it('rejects an answer length that leaves under 1024 tokens for context', () => {
    const errors = validateSettings({ ...DEFAULT_SETTINGS, contextWindow: 8192, maxAnswerTokens: 7500 });
    expect(errors.maxAnswerTokens).toBeDefined();
  });

  it('accepts an answer length that leaves exactly 1024 tokens', () => {
    const errors = validateSettings({ ...DEFAULT_SETTINGS, contextWindow: 8192, maxAnswerTokens: 7168 });
    expect(errors).toEqual({});
  });

  it('rejects an answer length under 1', () => {
    const errors = validateSettings({ ...DEFAULT_SETTINGS, maxAnswerTokens: 0 });
    expect(errors.maxAnswerTokens).toBeDefined();
  });

  it('rejects a temperature above 2', () => {
    const errors = validateSettings({ ...DEFAULT_SETTINGS, temperature: 2.1 });
    expect(errors.temperature).toBeDefined();
  });

  it('rejects a negative temperature', () => {
    const errors = validateSettings({ ...DEFAULT_SETTINGS, temperature: -0.1 });
    expect(errors.temperature).toBeDefined();
  });

  it('accepts temperature 0 and 2', () => {
    expect(validateSettings({ ...DEFAULT_SETTINGS, temperature: 0 })).toEqual({});
    expect(validateSettings({ ...DEFAULT_SETTINGS, temperature: 2 })).toEqual({});
  });
});

describe('normalizeBaseUrl', () => {
  it('trims whitespace and trailing slashes', () => {
    expect(normalizeBaseUrl('  http://localhost:8080/v1//  ')).toBe('http://localhost:8080/v1');
  });

  it('leaves a clean URL unchanged', () => {
    expect(normalizeBaseUrl('http://localhost:8080/v1')).toBe('http://localhost:8080/v1');
  });
});

describe('isLocalUrl', () => {
  it('treats http localhost and 127.0.0.1 on any port as local', () => {
    expect(isLocalUrl('http://localhost:8000/v1')).toBe(true);
    expect(isLocalUrl('http://127.0.0.1:4000/v1')).toBe(true);
  });

  it('treats a LAN address as not local', () => {
    expect(isLocalUrl('http://192.168.1.2:8080/v1')).toBe(false);
  });

  it('treats https localhost as not local, because only http is in host_permissions', () => {
    expect(isLocalUrl('https://localhost:8443/v1')).toBe(false);
  });

  it('treats an invalid URL as not local', () => {
    expect(isLocalUrl('nope')).toBe(false);
  });
});

describe('originPattern', () => {
  it('builds a match pattern without the port', () => {
    expect(originPattern('http://192.168.1.5:8080/v1')).toBe('http://192.168.1.5/*');
  });

  it('keeps the scheme', () => {
    expect(originPattern('https://llm.example.com/v1')).toBe('https://llm.example.com/*');
  });
});

describe('withDefaults', () => {
  it('fills in missing keys', () => {
    expect(withDefaults({ model: 'qwen' })).toEqual({ ...DEFAULT_SETTINGS, model: 'qwen' });
  });

  it('replaces values of the wrong type with the default', () => {
    expect(withDefaults({ contextWindow: '4096' })).toEqual(DEFAULT_SETTINGS);
  });

  it('ignores unknown keys', () => {
    expect(withDefaults({ other: 1 })).toEqual(DEFAULT_SETTINGS);
  });

  it('handles nothing stored', () => {
    expect(withDefaults(undefined)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('panel geometry', () => {
  it('places the default panel at the bottom right with a margin', () => {
    expect(defaultRect(1280, 800)).toEqual({ left: 1280 - 420 - 16, top: 800 - 560 - 16, width: 420, height: 560 });
  });

  it('keeps a rect that fits unchanged', () => {
    const rect = { left: 100, top: 100, width: 420, height: 560 };
    expect(clampRect(rect, 1280, 800)).toEqual(rect);
  });

  it('moves a rect that is off screen back into view', () => {
    expect(clampRect({ left: 1200, top: -50, width: 420, height: 560 }, 1280, 800)).toEqual({
      left: 860,
      top: 0,
      width: 420,
      height: 560,
    });
  });

  it('shrinks a rect larger than the viewport', () => {
    expect(clampRect({ left: 0, top: 0, width: 2000, height: 2000 }, 1280, 800)).toEqual({
      left: 0,
      top: 0,
      width: 1280,
      height: 800,
    });
  });

  it('enforces a minimum size', () => {
    const r = clampRect({ left: 10, top: 10, width: 50, height: 50 }, 1280, 800);
    expect(r.width).toBe(MIN_PANEL_WIDTH);
    expect(r.height).toBe(MIN_PANEL_HEIGHT);
  });

  it('uses the root element size, which leaves out scroll bars, on a page with a doctype', () => {
    const doc = { compatMode: 'CSS1Compat', documentElement: { clientWidth: 1265, clientHeight: 785 } };
    expect(viewportSize(doc, { innerWidth: 1280, innerHeight: 800 })).toEqual([1265, 785]);
  });

  it('uses the window size on a page with no doctype, where the root element is as tall as the content', () => {
    // Measured in Chrome on a page with no doctype.
    const doc = { compatMode: 'BackCompat', documentElement: { clientWidth: 1280, clientHeight: 3016 } };
    const [width, height] = viewportSize(doc, { innerWidth: 1280, innerHeight: 800 });
    expect([width, height]).toEqual([1280, 800]);
    expect(defaultRect(width, height).top).toBe(800 - 560 - 16);
  });
});
