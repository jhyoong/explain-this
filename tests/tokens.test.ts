import { describe, expect, it } from 'vitest';
import { estimateTokens } from '../lib/tokens';

describe('estimateTokens', () => {
  it('counts English as 1 token per 4 characters, rounded up', () => {
    expect(estimateTokens('hello world')).toBe(3); // 11 chars
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcde')).toBe(2);
  });

  it('counts each CJK character as 1 token', () => {
    expect(estimateTokens('你好世界')).toBe(4); // Han
    expect(estimateTokens('こんにちは')).toBe(5); // Hiragana
    expect(estimateTokens('カタカナ')).toBe(4); // Katakana
    expect(estimateTokens('안녕하세요')).toBe(5); // Hangul
  });

  it('adds CJK and other characters for mixed text', () => {
    // 2 Han characters + "Hello " (6 chars -> 2 tokens)
    expect(estimateTokens('Hello 世界')).toBe(4);
  });

  it('returns 0 for empty text', () => {
    expect(estimateTokens('')).toBe(0);
  });
});
