import { describe, expect, it } from 'vitest';
import { findAnchor } from '../lib/trim';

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
