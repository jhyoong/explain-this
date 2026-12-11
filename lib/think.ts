const OPEN = '<think>';
const CLOSE = '</think>';

export interface Split {
  content: string;
  reasoning: string;
}

/** Length of the longest end of `text` that is the start of `tag`. */
function partialTagLength(text: string, tag: string): number {
  for (let n = Math.min(tag.length - 1, text.length); n > 0; n--) {
    if (text.endsWith(tag.slice(0, n))) return n;
  }
  return 0;
}

/**
 * Splits inline <think>…</think> reasoning out of streamed content. Tags can
 * be spread across chunks: a possible partial tag at the end of a chunk is
 * held back until the next chunk shows what it is.
 */
export class ThinkSplitter {
  private inThink = false;
  private pending = '';

  push(text: string): Split {
    const out: Split = { content: '', reasoning: '' };
    let rest = this.pending + text;
    this.pending = '';
    while (rest) {
      const tag = this.inThink ? CLOSE : OPEN;
      const at = rest.indexOf(tag);
      if (at >= 0) {
        this.emit(out, rest.slice(0, at));
        rest = rest.slice(at + tag.length);
        this.inThink = !this.inThink;
        continue;
      }
      const keep = partialTagLength(rest, tag);
      this.emit(out, rest.slice(0, rest.length - keep));
      this.pending = rest.slice(rest.length - keep);
      break;
    }
    return out;
  }

  /** Call at the end of the stream. An unclosed think block counts as reasoning. */
  flush(): Split {
    const out: Split = { content: '', reasoning: '' };
    this.emit(out, this.pending);
    this.pending = '';
    return out;
  }

  private emit(out: Split, text: string) {
    if (this.inThink) out.reasoning += text;
    else out.content += text;
  }
}
