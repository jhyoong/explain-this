import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../lib/messages';
import { DEFAULT_SYSTEM_PROMPT } from '../lib/prompt';
import { estimateTokens } from '../lib/tokens';
import {
  computeBudget,
  cutToTokens,
  estimateMessages,
  findAnchor,
  fitHistory,
  FOLLOW_UP_QUESTION_TOKENS,
  trimPage,
} from '../lib/trim';

describe('findAnchor', () => {
  it('uses the only match', () => {
    const text = 'Intro text. The target phrase is here. Outro.';
    expect(findAnchor(text, 'target phrase', 0.9)).toEqual({ index: text.indexOf('target phrase'), found: true });
  });

  it('picks the match closest to the relative position when there are several', () => {
    const text = 'word ' + 'x'.repeat(100) + ' word ' + 'y'.repeat(100) + ' word';
    const second = text.indexOf('word', 10);
    const third = text.lastIndexOf('word');
    expect(findAnchor(text, 'word', 0.5).index).toBe(second);
    expect(findAnchor(text, 'word', 0.99).index).toBe(third);
    expect(findAnchor(text, 'word', 0).index).toBe(0);
  });

  it('matches when whitespace differs between the selection and the page', () => {
    const text = 'Alpha\n\nBeta gamma delta';
    expect(findAnchor(text, 'Alpha\nBeta  gamma', 0.5)).toEqual({ index: 0, found: true });
  });

  it('falls back to the first 60 characters of the selection', () => {
    const start = 'a'.repeat(30) + ' ' + 'b'.repeat(29); // 60 chars
    const text = `xxx ${start} page continues differently`;
    const selection = `${start} selection ends differently`;
    expect(findAnchor(text, selection, 0.5)).toEqual({ index: 4, found: true });
  });

  it('falls back to the last 60 characters of the selection', () => {
    const end = 'c'.repeat(30) + ' ' + 'd'.repeat(29); // 60 chars
    const text = `page starts differently ${end} yyy`;
    const selection = `selection starts differently ${end}`;
    expect(findAnchor(text, selection, 0.5)).toEqual({ index: text.indexOf(end), found: true });
  });

  it('anchors at the relative position when the selection is not found', () => {
    const text = 'x'.repeat(1000);
    expect(findAnchor(text, 'not on the page', 0.25)).toEqual({ index: 250, found: false });
  });

  it('anchors at the relative position for an empty selection', () => {
    expect(findAnchor('x'.repeat(100), '   ', 0.5)).toEqual({ index: 50, found: false });
  });
});

/** A page of numbered paragraphs, each about 25 tokens. */
function page(count: number): string {
  return Array.from({ length: count }, (_, i) => `Paragraph ${i} ${'word '.repeat(18)}`.trim()).join('\n\n');
}

describe('trimPage', () => {
  it('returns the page unchanged when it fits', () => {
    const text = page(10);
    const r = trimPage(text, 'Paragraph 5', 0.5, 10_000);
    expect(r).toEqual({
      text,
      trimmed: false,
      originalTokens: estimateTokens(text),
      sentTokens: estimateTokens(text),
      fallbackUsed: false,
    });
  });

  it('keeps whole paragraphs around an anchor in the middle, more before than after', () => {
    const text = page(200);
    const r = trimPage(text, 'Paragraph 100 ', 0.5, 600);
    expect(r.trimmed).toBe(true);
    expect(r.sentTokens).toBeLessThanOrEqual(600);
    expect(r.text).toContain('Paragraph 100 ');
    expect(r.text.startsWith('[…]\n\n')).toBe(true);
    expect(r.text.endsWith('\n\n[…]')).toBe(true);
    const kept = r.text.match(/Paragraph \d+/g)!.map((p) => Number(p.split(' ')[1]));
    const before = kept.filter((n) => n < 100).length;
    const after = kept.filter((n) => n > 100).length;
    expect(before).toBeGreaterThan(after);
    expect(before).toBeLessThanOrEqual(after * 2 + 2);
    // Whole paragraphs only: every kept paragraph is complete.
    for (const para of r.text.split('\n\n').filter((p) => p !== '[…]')) {
      expect(para.split(' ').length).toBe(20);
    }
  });

  it('gives the unused budget to the end when the anchor is near the start', () => {
    const text = page(200);
    const r = trimPage(text, 'Paragraph 1 ', 0, 600);
    expect(r.text.startsWith('Paragraph 0 ')).toBe(true);
    expect(r.text.endsWith('\n\n[…]')).toBe(true);
    expect(r.sentTokens).toBeGreaterThan(500);
    expect(r.sentTokens).toBeLessThanOrEqual(600);
  });

  it('gives the unused budget to the start when the anchor is near the end', () => {
    const text = page(200);
    const r = trimPage(text, 'Paragraph 199 ', 1, 600);
    expect(r.text.endsWith('Paragraph 199 ' + 'word '.repeat(18).trim())).toBe(true);
    expect(r.text.startsWith('[…]\n\n')).toBe(true);
    expect(r.sentTokens).toBeGreaterThan(500);
    expect(r.sentTokens).toBeLessThanOrEqual(600);
  });

  it('cuts by characters around the anchor when its paragraph alone is over budget', () => {
    const words = Array.from({ length: 5000 }, (_, i) => `w${i}`);
    const text = words.join(' '); // one huge paragraph with no newlines
    const r = trimPage(text, 'w2500', 0.5, 500);
    expect(r.trimmed).toBe(true);
    expect(r.sentTokens).toBeLessThanOrEqual(500);
    expect(r.text).toContain('w2500');
    const at = r.text.indexOf('w2500');
    expect(at).toBeGreaterThan((r.text.length - at) * 1.5); // about 2:1 before:after
  });

  it('splits a very large paragraph on single newlines', () => {
    const lines = Array.from({ length: 400 }, (_, i) => `Line ${i} ${'x '.repeat(10)}`.trim());
    const text = `Intro\n\n${lines.join('\n')}`;
    const r = trimPage(text, 'Line 200 ', 0.5, 400);
    expect(r.text).toContain('Line 200 ');
    expect(r.sentTokens).toBeLessThanOrEqual(400);
    for (const line of r.text.split('\n').filter((l) => l.startsWith('Line '))) {
      expect(line.split(' ').length).toBe(12); // whole lines only
    }
  });

  it('resolves a repeated selection by relative position', () => {
    const text = page(200).replace('Paragraph 30 ', 'Paragraph 30 target ').replace('Paragraph 170 ', 'Paragraph 170 target ');
    const r = trimPage(text, 'target', 0.85, 300);
    expect(r.text).toContain('Paragraph 170 target');
    expect(r.text).not.toContain('Paragraph 30 target');
    expect(r.fallbackUsed).toBe(false);
  });

  it('anchors at the relative position when the selection is not found', () => {
    const text = page(200);
    const r = trimPage(text, 'nowhere on this page', 0.25, 300);
    expect(r.fallbackUsed).toBe(true);
    expect(r.text).toContain('Paragraph 50 ');
  });
});

describe('cutToTokens', () => {
  it('keeps the longest start that fits', () => {
    expect(cutToTokens('abcdefghij', 2)).toBe('abcdefgh');
  });

  it('returns short text unchanged', () => {
    expect(cutToTokens('abc', 10)).toBe('abc');
  });
});

describe('computeBudget', () => {
  const base = { contextWindow: 8192, maxAnswerTokens: 1024, systemPrompt: 'x'.repeat(400), extra: '' };
  /** Room kept for the first answer and a follow-up question with the base settings. */
  const reserve = 1024 + FOLLOW_UP_QUESTION_TOKENS;

  it('subtracts the answer, system prompt, selection, 300 overhead and follow-up room from the window', () => {
    const b = computeBudget({ ...base, selection: 'y'.repeat(400) });
    expect(b).toEqual({
      selection: 'y'.repeat(400),
      selectionCut: false,
      pageBudget: 8192 - 1024 - 100 - 100 - 300 - reserve,
      tooSmall: false,
    });
  });

  it('also subtracts the title and URL', () => {
    const b = computeBudget({ ...base, selection: 'y'.repeat(400), extra: 'z'.repeat(400) });
    expect(b.pageBudget).toBe(8192 - 1024 - 100 - 100 - 300 - 100 - reserve);
  });

  it('cuts a selection longer than half of the page budget', () => {
    const b = computeBudget({ ...base, selection: 'y'.repeat(40_000) });
    const available = 8192 - 1024 - 100 - 300;
    expect(b.selectionCut).toBe(true);
    expect(estimateTokens(b.selection)).toBeLessThanOrEqual(Math.floor(available / 2));
    expect(b.pageBudget).toBe(available - estimateTokens(b.selection) - reserve);
  });

  it('caps the follow-up room at a quarter of the window left after the answer', () => {
    const b = computeBudget({ ...base, contextWindow: 4096, selection: 'y'.repeat(400) });
    expect(b.pageBudget).toBe(4096 - 1024 - 100 - 100 - 300 - (4096 - 1024) / 4);
  });

  it('still sends the first request in the smallest allowed window with a short selection', () => {
    const b = computeBudget({
      contextWindow: 2048,
      maxAnswerTokens: 1024,
      systemPrompt: DEFAULT_SYSTEM_PROMPT,
      selection: 'Lexers are generally quite simple',
      extra: 'Lexical analysis - Wikipedia\nhttps://en.wikipedia.org/wiki/Lexical_analysis',
    });
    expect(b.tooSmall).toBe(false);
  });

  it('flags a budget under 500 as too small', () => {
    const b = computeBudget({ ...base, contextWindow: 2048, maxAnswerTokens: 1024, selection: 'y'.repeat(1200) });
    expect(b.tooSmall).toBe(true);
  });
});

describe('fitHistory', () => {
  const msg = (role: ChatMessage['role'], tokens: number): ChatMessage => ({ role, content: 'a'.repeat(tokens * 4) });

  it('returns the messages unchanged when they fit', () => {
    const messages = [msg('system', 10), msg('user', 100), msg('assistant', 50), msg('user', 10)];
    expect(fitHistory(messages, 1000, 100)).toEqual({ messages, dropped: false, fits: true });
  });

  it('drops the oldest follow-up pairs first', () => {
    const [sys, first, a1, q2, a2, q3, a3, q4] = [
      msg('system', 10),
      msg('user', 100),
      msg('assistant', 50),
      msg('user', 100),
      msg('assistant', 100),
      msg('user', 100),
      msg('assistant', 100),
      msg('user', 10),
    ];
    const all = [sys!, first!, a1!, q2!, a2!, q3!, a3!, q4!];
    const limit = estimateMessages([sys!, first!, a1!, q3!, a3!, q4!]) + 100;
    expect(fitHistory(all, limit, 100)).toEqual({ messages: [sys, first, a1, q3, a3, q4], dropped: true, fits: true });
  });

  it('drops the first answer as a last resort, after all older follow-up pairs', () => {
    const [sys, first, a1, q2, a2, q3] = [
      msg('system', 10),
      msg('user', 500),
      msg('assistant', 500),
      msg('user', 100),
      msg('assistant', 100),
      msg('user', 100),
    ];
    // Dropping q2 and a2 is not enough. The latest question joins the first
    // message, so user and assistant roles keep alternating.
    expect(fitHistory([sys!, first!, a1!, q2!, a2!, q3!], 1000, 100)).toEqual({
      messages: [sys, { role: 'user', content: `${first!.content}\n\n${q3!.content}` }],
      dropped: true,
      fits: true,
    });
  });

  it('never drops the first message or the latest question', () => {
    const messages = [msg('user', 500), msg('assistant', 500), msg('user', 100), msg('assistant', 100), msg('user', 500)];
    // Too small even after dropping the first answer.
    const r = fitHistory(messages, 1000, 100);
    expect(r.fits).toBe(false);
    expect(r.messages[0]).toBe(messages[0]);
    expect(r.messages[r.messages.length - 1]).toBe(messages[4]);
  });

  it('reports a first request that does not fit', () => {
    const messages = [msg('system', 10), msg('user', 5000)];
    expect(fitHistory(messages, 4096, 1024)).toEqual({ messages, dropped: false, fits: false });
  });
});
