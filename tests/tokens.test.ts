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

  it('counts each CJK punctuation mark and fullwidth form as 1 token', () => {
    expect(estimateTokens('。、「」')).toBe(4); // CJK punctuation
    expect(estimateTokens('ＡＢ１！')).toBe(4); // fullwidth forms
    expect(estimateTokens('你好。')).toBe(3);
  });

  it('counts Cyrillic and other non-ASCII letters as 1 token per 2 characters', () => {
    expect(estimateTokens('Привет')).toBe(3); // 6 Cyrillic
    // 9 Cyrillic (4.5 tokens) + 1 space (0.25 tokens), rounded up
    expect(estimateTokens('Привет мир')).toBe(5);
    expect(estimateTokens('Γειά')).toBe(2); // Greek
  });

  it('counts digits as 1 token per 2 characters', () => {
    expect(estimateTokens('1234567890')).toBe(5);
    // "abc " (1 token) + "12" (1 token)
    expect(estimateTokens('abc 12')).toBe(2);
  });

  it('returns 0 for empty text', () => {
    expect(estimateTokens('')).toBe(0);
  });
});
