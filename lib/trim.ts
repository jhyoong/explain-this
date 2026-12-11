import type { ChatMessage } from './messages';
import { estimateTokens } from './tokens';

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

// Budget

/** Prompt template and chat overhead, in tokens. */
export const TEMPLATE_OVERHEAD = 300;
/** Below this many tokens for the page, the request is not sent. */
export const MIN_PAGE_BUDGET = 500;
/** Room for a follow-up question, kept on top of one answer, so the first follow-up fits on a long page. */
export const FOLLOW_UP_QUESTION_TOKENS = 500;

export interface BudgetInput {
  contextWindow: number;
  maxAnswerTokens: number;
  systemPrompt: string;
  selection: string;
  /** Other text in the first message, such as the title and URL. */
  extra: string;
}

export interface Budget {
  /** The selection to send, cut if it was very long. */
  selection: string;
  selectionCut: boolean;
  pageBudget: number;
  tooSmall: boolean;
}

/** The longest start of `text` whose estimate fits in `maxTokens`. */
export function cutToTokens(text: string, maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (estimateTokens(text.slice(0, mid)) <= maxTokens) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo);
}

export function computeBudget(input: BudgetInput): Budget {
  const available =
    input.contextWindow -
    input.maxAnswerTokens -
    estimateTokens(input.systemPrompt) -
    estimateTokens(input.extra) -
    TEMPLATE_OVERHEAD;
  let selection = input.selection;
  let selectionCut = false;
  // A selection over half of the room would leave little page context.
  if (estimateTokens(selection) > available / 2) {
    selection = cutToTokens(selection, Math.max(0, Math.floor(available / 2)));
    selectionCut = true;
  }
  const room = available - estimateTokens(selection);
  // Keep room for the first answer and a follow-up question. In smaller windows
  // this is capped at a quarter of the window left after the answer, and it
  // never pushes the page under the minimum, so small windows still work.
  const followUp = Math.max(
    0,
    Math.min(
      input.maxAnswerTokens + FOLLOW_UP_QUESTION_TOKENS,
      Math.floor((input.contextWindow - input.maxAnswerTokens) / 4),
      room - MIN_PAGE_BUDGET,
    ),
  );
  const pageBudget = room - followUp;
  return { selection, selectionCut, pageBudget, tooSmall: pageBudget < MIN_PAGE_BUDGET };
}

// Trimming

export interface TrimResult {
  text: string;
  trimmed: boolean;
  originalTokens: number;
  sentTokens: number;
  /** True when the selection was not found and its relative position was used instead. */
  fallbackUsed: boolean;
}

const MARKER = '[…]';
/** Room kept for the [...] markers at both ends. */
const MARKER_TOKENS = 4;

interface Span {
  start: number;
  end: number;
}

/**
 * Paragraphs (split on blank lines), with very large paragraphs split on
 * single newlines. Spans exclude the separators.
 */
function splitUnits(text: string, room: number): Span[] {
  const units: Span[] = [];
  const addParagraph = (start: number, end: number) => {
    if (end <= start) return;
    if (estimateTokens(text.slice(start, end)) <= room / 4) {
      units.push({ start, end });
      return;
    }
    let lineStart = start;
    for (let k = start; k <= end; k++) {
      if (k === end || text[k] === '\n') {
        if (k > lineStart) units.push({ start: lineStart, end: k });
        lineStart = k + 1;
      }
    }
  };
  const separator = /\n\n+/g;
  let start = 0;
  for (const match of text.matchAll(separator)) {
    addParagraph(start, match.index);
    start = match.index + match[0].length;
  }
  addParagraph(start, text.length);
  return units;
}

/** The largest window around the anchor, split 2:1 before:after, that fits in `room`. */
function charWindow(text: string, anchor: number, room: number): Span {
  const windowAt = (size: number): Span => {
    let start = anchor - Math.floor((size * 2) / 3);
    start = Math.max(0, Math.min(start, text.length - size));
    return { start, end: start + size };
  };
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const w = windowAt(mid);
    if (estimateTokens(text.slice(w.start, w.end)) <= room) lo = mid;
    else hi = mid - 1;
  }
  return windowAt(lo);
}

/** Keep whole paragraphs around the anchor: two-thirds of the budget before it, one-third after. */
function paragraphWindow(units: Span[], tokens: number[], i: number, room: number): Span {
  let lo = i;
  let hi = i;
  const rest = room - tokens[i]!;
  let before = Math.floor((rest * 2) / 3);
  let after = rest - before;
  const growBefore = () => {
    while (lo > 0 && tokens[lo - 1]! <= before) before -= tokens[--lo]!;
  };
  const growAfter = () => {
    while (hi < units.length - 1 && tokens[hi + 1]! <= after) after -= tokens[++hi]!;
  };
  growBefore();
  growAfter();
  // A side that reached the start or end of the page gives its unused budget to the other side.
  if (lo === 0) {
    after += before;
    before = 0;
    growAfter();
  } else if (hi === units.length - 1) {
    before += after;
    after = 0;
    growBefore();
  }
  return { start: units[lo]!.start, end: units[hi]!.end };
}

export function trimAround(text: string, anchor: number, budget: number): Omit<TrimResult, 'fallbackUsed'> {
  const originalTokens = estimateTokens(text);
  if (originalTokens <= budget) return { text, trimmed: false, originalTokens, sentTokens: originalTokens };

  const room = Math.max(0, budget - MARKER_TOKENS);
  const units = splitUnits(text, room);
  // +1 per unit covers the separator, so the joined text never goes over.
  const tokens = units.map((u) => estimateTokens(text.slice(u.start, u.end)) + 1);
  let i = units.findIndex((u) => u.end > anchor);
  if (i < 0) i = units.length - 1;

  const span = i < 0 || tokens[i]! > room ? charWindow(text, anchor, room) : paragraphWindow(units, tokens, i, room);
  const body = text.slice(span.start, span.end);
  const out = (span.start > 0 ? `${MARKER}\n\n` : '') + body + (span.end < text.length ? `\n\n${MARKER}` : '');
  return { text: out, trimmed: true, originalTokens, sentTokens: estimateTokens(out) };
}

/** Trim the page to `budget` tokens, centred on the selection. */
export function trimPage(text: string, selection: string, relativePos: number, budget: number): TrimResult {
  const anchor = findAnchor(text, selection, relativePos);
  return { ...trimAround(text, anchor.index, budget), fallbackUsed: !anchor.found };
}

// Follow-up history

/** About 4 tokens per message for role markers. */
export function estimateMessages(messages: ChatMessage[]): number {
  return messages.reduce((sum, m) => sum + estimateTokens(m.content) + 4, 0);
}

export interface FitResult {
  messages: ChatMessage[];
  dropped: boolean;
  fits: boolean;
}

/**
 * Drop the oldest follow-up question and answer pairs until the request fits.
 * As a last resort, drop the first answer too. Never drops the first message
 * (page context) or the latest question.
 */
export function fitHistory(messages: ChatMessage[], contextWindow: number, maxAnswerTokens: number): FitResult {
  const fits = (m: ChatMessage[]) => estimateMessages(m) + maxAnswerTokens <= contextWindow;
  if (fits(messages)) return { messages, dropped: false, fits: true };

  const firstLength = messages[0]?.role === 'system' ? 2 : 1;
  let headLength = firstLength;
  if (messages[headLength]?.role === 'assistant') headLength++;
  if (messages.length <= headLength) return { messages, dropped: false, fits: false };

  const head = messages.slice(0, headLength);
  const latest = messages.slice(-1);
  let middle = messages.slice(headLength, -1);
  while (middle.length >= 2) {
    middle = middle.slice(2);
    const candidate = [...head, ...middle, ...latest];
    if (fits(candidate)) return { messages: candidate, dropped: true, fits: true };
  }
  if (headLength > firstLength) {
    // Drop the first answer. The latest question joins the first message, so
    // user and assistant roles keep alternating, which some chat templates require.
    const first = messages[firstLength - 1]!;
    const joined: ChatMessage = { role: 'user', content: `${first.content}\n\n${latest[0]!.content}` };
    const candidate = [...messages.slice(0, firstLength - 1), joined];
    if (fits(candidate)) return { messages: candidate, dropped: true, fits: true };
  }
  return { messages: [...head, ...middle, ...latest], dropped: middle.length < messages.length - headLength - 1, fits: false };
}
