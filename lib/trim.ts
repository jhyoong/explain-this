export interface Anchor {
  /** Character offset in the page text that trimming centres on. */
  index: number;
  /** False when the selection was not found and the relative position was used. */
  found: boolean;
}

const EDGE_CHARS = 60;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Start offsets of every match of `needle`, allowing any whitespace between words. */
function matchOffsets(text: string, needle: string): number[] {
  const words = needle.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const re = new RegExp(words.map(escapeRegExp).join('\\s+'), 'g');
  return Array.from(text.matchAll(re), (m) => m.index);
}

function closest(offsets: number[], target: number): number {
  return offsets.reduce((best, o) => (Math.abs(o - target) < Math.abs(best - target) ? o : best));
}

/**
 * Find where the selection is in the page text. With several matches, use the
 * one closest to the selection's relative position on the page. If the whole
 * selection is not found, try its first 60 characters, then its last 60.
 */
export function findAnchor(text: string, selection: string, relativePos: number): Anchor {
  const target = Math.round(relativePos * text.length);
  const sel = selection.trim();
  const candidates = [sel];
  if (sel.length > EDGE_CHARS) candidates.push(sel.slice(0, EDGE_CHARS), sel.slice(-EDGE_CHARS));
  for (const needle of candidates) {
    const offsets = matchOffsets(text, needle);
    if (offsets.length > 0) return { index: closest(offsets, target), found: true };
  }
  return { index: target, found: false };
}
