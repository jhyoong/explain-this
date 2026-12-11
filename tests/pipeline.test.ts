import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { readMainContent } from '../lib/extract';
import { buildFirstMessage, buildHistory, DEFAULT_SYSTEM_PROMPT } from '../lib/prompt';
import { DEFAULT_SETTINGS } from '../lib/settings';
import { computeBudget, estimateMessages, trimPage } from '../lib/trim';

describe('first request built from the saved Wikipedia article', () => {
  const html = readFileSync(new URL('./fixtures/wikipedia-lexical-analysis.html', import.meta.url), 'utf8');
  const url = 'https://en.wikipedia.org/wiki/Lexical_analysis';
  const doc = new JSDOM(html, { url }).window.document;
  const pageText = readMainContent(doc)!;
  const selection = 'Lexers are generally quite simple';

  it('fits the context window and keeps the text around the selection', () => {
    const settings = { ...DEFAULT_SETTINGS, contextWindow: 4096 };
    const title = doc.title;
    const budget = computeBudget({
      contextWindow: settings.contextWindow,
      maxAnswerTokens: settings.maxAnswerTokens,
      systemPrompt: settings.systemPrompt,
      selection,
      extra: `${title}\n${url}`,
    });
    const trim = trimPage(pageText, budget.selection, pageText.indexOf(selection) / pageText.length, budget.pageBudget);

    expect(trim.trimmed).toBe(true);
    expect(trim.fallbackUsed).toBe(false);
    expect(trim.text).toContain(selection);

    const first = buildFirstMessage({ title, url, pageText: trim.text, selection: budget.selection, trimmed: true });
    const messages = buildHistory(DEFAULT_SYSTEM_PROMPT, first, [{ question: null, answer: '' }], 0);
    expect(estimateMessages(messages) + settings.maxAnswerTokens).toBeLessThanOrEqual(settings.contextWindow);
  });
});
