/** Characters a long sentence may be cut after, besides whitespace. */
const SOFT_BREAKS = new Set([',', '，', '、', ';', '；']);
const SPEAKABLE = /[\p{L}\p{N}]/u;

/** Sentences of one line, trimmed, without empty ones. */
function sentences(line: string): string[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  return Array.from(segmenter.segment(line), (s) => s.segment.trim()).filter(Boolean);
}

/**
 * Index to cut a too-long sentence after: the last whitespace at 1..maxChars or
 * the last soft break at 1..maxChars-1, whichever is later. -1 if there is none.
 * Either way the part before the cut is at most maxChars long once trimmed.
 */
function cutIndex(sentence: string, maxChars: number): number {
  for (let i = Math.min(maxChars, sentence.length - 1); i >= 1; i--) {
    const ch = sentence[i]!;
    if (/\s/.test(ch) || (i < maxChars && SOFT_BREAKS.has(ch))) return i;
  }
  return -1;
}

/** Cut a sentence into parts of at most maxChars characters. */
function cutSentence(sentence: string, maxChars: number): string[] {
  const parts: string[] = [];
  let rest = sentence;
  while (rest.length > maxChars) {
    const i = cutIndex(rest, maxChars);
    if (i === -1) {
      parts.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
    } else {
      parts.push(rest.slice(0, i + 1).trim());
      rest = rest.slice(i + 1).trim();
    }
  }
  if (rest) parts.push(rest);
  return parts;
}

/**
 * Split text into chunks of at most maxChars characters for text-to-speech
 * requests. Whole sentences are kept together where they fit. Chunks with no
 * letters or digits are dropped, because some TTS servers reject them.
 */
export function splitIntoChunks(text: string, maxChars: number): string[] {
  const pieces = text
    .split('\n')
    .flatMap(sentences)
    .flatMap((s) => cutSentence(s, maxChars));

  const chunks: string[] = [];
  let current = '';
  for (const piece of pieces) {
    const joined = current ? `${current} ${piece}` : piece;
    if (joined.length <= maxChars) {
      current = joined;
    } else {
      if (current) chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);
  return chunks.filter((c) => SPEAKABLE.test(c));
}
