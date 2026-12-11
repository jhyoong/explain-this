const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;

/**
 * Rough token count without a tokenizer: 1 token per CJK character, 1 token
 * per 4 other characters, rounded up. Slightly high for English, which is the
 * safer direction.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  let cjkUnits = 0;
  for (const match of text.matchAll(CJK_RE)) {
    cjk++;
    cjkUnits += match[0].length;
  }
  return cjk + Math.ceil((text.length - cjkUnits) / 4);
}
