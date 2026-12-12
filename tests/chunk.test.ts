import { describe, expect, it } from 'vitest';
import { splitIntoChunks } from '../lib/chunk';

describe('splitIntoChunks', () => {
  it('returns no chunks for empty or blank text', () => {
    expect(splitIntoChunks('', 400)).toEqual([]);
    expect(splitIntoChunks('   \n\n ', 400)).toEqual([]);
  });

  it('keeps short text as one chunk', () => {
    expect(splitIntoChunks('Hello there. How are you?', 400)).toEqual(['Hello there. How are you?']);
  });

  it('groups whole sentences up to the limit', () => {
    expect(splitIntoChunks('One two. Three four. Five six.', 20)).toEqual(['One two. Three four.', 'Five six.']);
  });

  it('treats a line break as the end of a sentence', () => {
    expect(splitIntoChunks('First line\nSecond line', 12)).toEqual(['First line', 'Second line']);
  });

  it('cuts a long sentence at the last space before the limit', () => {
    expect(splitIntoChunks('aaaa bbbb cccc dddd', 10)).toEqual(['aaaa bbbb', 'cccc dddd']);
    expect(splitIntoChunks('aaaa bbbb cccc dddd', 9)).toEqual(['aaaa bbbb', 'cccc dddd']);
  });

  it('cuts after a comma when that is the last break before the limit', () => {
    expect(splitIntoChunks('alpha,beta,gamma', 12)).toEqual(['alpha,beta,', 'gamma']);
  });

  it('cuts text without spaces at the limit', () => {
    expect(splitIntoChunks('一二三四五六七八九十', 4)).toEqual(['一二三四', '五六七八', '九十']);
  });

  it('drops chunks with no letters or digits', () => {
    expect(splitIntoChunks('Hello.\n—\nWorld.', 7)).toEqual(['Hello.', 'World.']);
    expect(splitIntoChunks('— …', 400)).toEqual([]);
  });

  it('keeps every word, in order, with no chunk over the limit', () => {
    const text = Array.from({ length: 60 }, (_, i) => `word${i}${i % 7 === 6 ? '.' : i % 3 === 2 ? ',' : ''}`).join(' ');
    const chunks = splitIntoChunks(text, 50);
    expect(chunks.every((c) => c.length <= 50)).toBe(true);
    expect(chunks.join(' ').split(/\s+/)).toEqual(text.split(/\s+/));
  });
});
