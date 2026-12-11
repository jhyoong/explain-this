import { describe, expect, it } from 'vitest';
import { isCloseKey, isSendKey } from '../lib/keys';

const key = (k: string, extra: { shiftKey?: boolean; isComposing?: boolean } = {}) => ({
  key: k,
  shiftKey: false,
  isComposing: false,
  ...extra,
});

describe('isCloseKey', () => {
  it('closes on Escape', () => {
    expect(isCloseKey(key('Escape'))).toBe(true);
  });

  it('does not close on Escape that cancels an IME composition', () => {
    expect(isCloseKey(key('Escape', { isComposing: true }))).toBe(false);
  });
});

describe('isSendKey', () => {
  it('sends on Enter', () => {
    expect(isSendKey(key('Enter'))).toBe(true);
  });

  it('adds a new line on Shift+Enter', () => {
    expect(isSendKey(key('Enter', { shiftKey: true }))).toBe(false);
  });

  it('does not send on Enter that confirms an IME composition', () => {
    expect(isSendKey(key('Enter', { isComposing: true }))).toBe(false);
  });
});
