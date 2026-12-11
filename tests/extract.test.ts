import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { blockText, normalizeText, readMainContent, useMainContent } from '../lib/extract';

function fixture(name: string, url: string): Document {
  const html = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
  return new JSDOM(html, { url }).window.document;
}

function fragment(html: string): Element {
  const doc = new JSDOM(`<div id="root">${html}</div>`).window.document;
  return doc.getElementById('root')!;
}

describe('normalizeText', () => {
  it('trims trailing spaces on each line', () => {
    expect(normalizeText('one   \ntwo\t\nthree')).toBe('one\ntwo\nthree');
  });

  it('collapses runs of spaces and tabs', () => {
    expect(normalizeText('a  \t b')).toBe('a b');
  });

  it('collapses 3 or more newlines into 2', () => {
    expect(normalizeText('a\n\n\n\nb\n\nc')).toBe('a\n\nb\n\nc');
  });

  it('treats lines with only spaces as blank', () => {
    expect(normalizeText('a\n  \n \n\nb')).toBe('a\n\nb');
  });

  it('turns non-breaking spaces and CRLF into plain spaces and newlines', () => {
    expect(normalizeText('a b\r\nc')).toBe('a b\nc');
  });

  it('trims the whole text', () => {
    expect(normalizeText('\n\n  a  \n\n')).toBe('a');
  });
});

describe('blockText', () => {
  it('separates block elements with blank lines', () => {
    expect(normalizeText(blockText(fragment('<p>One</p><p>Two</p>')))).toBe('One\n\nTwo');
  });

  it('keeps inline elements on the same line', () => {
    expect(normalizeText(blockText(fragment('<p>a <b>bold</b>\n   word</p>')))).toBe('a bold word');
  });

  it('turns <br> into a newline', () => {
    expect(normalizeText(blockText(fragment('<p>line one<br>line two</p>')))).toBe('line one\nline two');
  });

  it('skips script and style', () => {
    expect(normalizeText(blockText(fragment('<p>text</p><script>var x</script><style>p{}</style>')))).toBe(
      'text',
    );
  });

  it('keeps line breaks inside <pre>', () => {
    expect(normalizeText(blockText(fragment('<pre>a\nb</pre>')))).toBe('a\nb');
  });
});

describe('readMainContent', () => {
  it('returns the article text of a Wikipedia page without the site navigation', () => {
    const doc = fixture('wikipedia-lexical-analysis.html', 'https://en.wikipedia.org/wiki/Lexical_analysis');
    const text = readMainContent(doc);
    expect(text).not.toBeNull();
    expect(text).toContain('Lexical tokenization is conversion of a text into');
    expect(text).not.toContain('Jump to content');
    expect(text).not.toContain('Main menu');
  });

  it('keeps paragraphs separate', () => {
    const doc = fixture('wikipedia-lexical-analysis.html', 'https://en.wikipedia.org/wiki/Lexical_analysis');
    const text = readMainContent(doc)!;
    const first = text.indexOf('Lexical tokenization is conversion');
    const second = text.indexOf('Lexical tokenization is related to');
    expect(first).toBeGreaterThanOrEqual(0);
    expect(text.slice(first, second)).toContain('\n\n');
  });

  it('does not change the original document', () => {
    const doc = fixture('wikipedia-lexical-analysis.html', 'https://en.wikipedia.org/wiki/Lexical_analysis');
    const before = doc.body.innerHTML.length;
    readMainContent(doc);
    expect(doc.body.innerHTML.length).toBe(before);
  });

  it('returns nothing or very little for a page with almost no content', () => {
    const doc = fixture('example-com.html', 'https://example.com/');
    const text = readMainContent(doc);
    expect(text === null || text.length < 500).toBe(true);
  });
});

describe('useMainContent', () => {
  const longText = 'Intro. ' + 'Filler sentence here. '.repeat(40) + 'The selected words are here.';

  it('is true when the main content is long enough and contains the selection', () => {
    expect(useMainContent(longText, 'selected words', 0.9)).toBe(true);
  });

  it('is false when the selection is not in the main content', () => {
    expect(useMainContent(longText, 'something in the sidebar', 0.5)).toBe(false);
  });

  it('is false when the main content is under 500 characters', () => {
    expect(useMainContent('Short text with selected words.', 'selected words', 0.5)).toBe(false);
  });

  it('is false when there is no main content', () => {
    expect(useMainContent(null, 'selected words', 0.5)).toBe(false);
  });
});
