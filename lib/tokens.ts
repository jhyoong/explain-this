/** CJK characters, CJK punctuation (U+3000 to U+303F) and fullwidth forms (U+FF00 to U+FFEF). */
const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}　-〿＀-￯]/u;

/**
 * Rough token count without a tokenizer, rounded up:
 * - CJK characters, CJK punctuation and fullwidth forms: 1 token each.
 * - Digits and other non-ASCII characters (Cyrillic, Greek, Arabic and so on): 1 token per 2 characters.
 * - Everything else (ASCII letters, spaces, punctuation): 1 token per 4 characters.
 * Approximate, and meant to err on the high side.
 */
export function estimateTokens(text: string): number {
  let cjk = 0;
  let half = 0;
  let quarter = 0;
  for (const ch of text) {
    if (ch < '\x80') {
      if (ch >= '0' && ch <= '9') half++;
      else quarter++;
    } else if (CJK_RE.test(ch)) {
      cjk++;
    } else {
      half++;
    }
  }
  return cjk + Math.ceil((2 * half + quarter) / 4);
}
