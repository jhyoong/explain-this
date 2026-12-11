import { describe, expect, it } from 'vitest';
import { buildFirstMessage, buildHistory } from '../lib/prompt';

describe('buildFirstMessage', () => {
  const base = { title: 'Page', url: 'https://example.com/a', pageText: 'Body text', selection: 'Body' };

  it('builds the message without the trim note', () => {
    expect(buildFirstMessage({ ...base, trimmed: false })).toBe(
      [
        'Page title: Page',
        'URL: https://example.com/a',
        '',
        '<page>',
        'Body text',
        '</page>',
        '',
        'Explain this highlighted text:',
        '<highlight>',
        'Body',
        '</highlight>',
      ].join('\n'),
    );
  });

  it('adds the trim note when the page was trimmed', () => {
    expect(buildFirstMessage({ ...base, trimmed: true })).toBe(
      [
        'Page title: Page',
        'URL: https://example.com/a',
        'Note: only part of the page is included, centred on the highlighted text.',
        '',
        '<page>',
        'Body text',
        '</page>',
        '',
        'Explain this highlighted text:',
        '<highlight>',
        'Body',
        '</highlight>',
      ].join('\n'),
    );
  });
});

describe('buildHistory', () => {
  it('sends the system prompt and the first message for the first request', () => {
    expect(buildHistory('sys', 'first', [{ question: null, answer: '' }], 0)).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'first' },
    ]);
  });

  it('leaves out an empty system prompt', () => {
    expect(buildHistory('  ', 'first', [{ question: null, answer: '' }], 0)).toEqual([
      { role: 'user', content: 'first' },
    ]);
  });

  it('adds earlier answers and questions, then the latest question', () => {
    const exchanges = [
      { question: null, answer: 'A1' },
      { question: 'Q2', answer: 'A2' },
      { question: 'Q3', answer: '' },
    ];
    expect(buildHistory('sys', 'first', exchanges, 2)).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'A1' },
      { role: 'user', content: 'Q2' },
      { role: 'assistant', content: 'A2' },
      { role: 'user', content: 'Q3' },
    ]);
  });

  it('skips earlier follow-ups that got no answer, so roles keep alternating', () => {
    const exchanges = [
      { question: null, answer: 'A1' },
      { question: 'Q2 failed', answer: '' },
      { question: 'Q3', answer: '' },
    ];
    expect(buildHistory('', 'first', exchanges, 2)).toEqual([
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'A1' },
      { role: 'user', content: 'Q3' },
    ]);
  });

  it('ignores exchanges after the one being sent (retrying an earlier one)', () => {
    const exchanges = [
      { question: null, answer: 'A1' },
      { question: 'Q2', answer: '' },
      { question: 'Q3', answer: 'A3' },
    ];
    expect(buildHistory('', 'first', exchanges, 1)).toEqual([
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'A1' },
      { role: 'user', content: 'Q2' },
    ]);
  });
});
