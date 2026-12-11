import { describe, expect, it } from 'vitest';
import { ThinkSplitter } from '../lib/think';

function run(chunks: string[]) {
  const s = new ThinkSplitter();
  let content = '';
  let reasoning = '';
  for (const c of [...chunks.map((c) => s.push(c)), s.flush()]) {
    content += c.content;
    reasoning += c.reasoning;
  }
  return { content, reasoning };
}

describe('ThinkSplitter', () => {
  it('passes text without tags through as content', () => {
    expect(run(['Hello ', 'world'])).toEqual({ content: 'Hello world', reasoning: '' });
  });

  it('splits a think block in one chunk', () => {
    expect(run(['<think>reason</think>answer'])).toEqual({ content: 'answer', reasoning: 'reason' });
  });

  it('handles tags split across chunks', () => {
    expect(run(['<thi', 'nk>rea', 'son</th', 'ink>ans', 'wer'])).toEqual({ content: 'answer', reasoning: 'reason' });
  });

  it('handles a tag split one character at a time', () => {
    expect(run('<think>r</think>a'.split(''))).toEqual({ content: 'a', reasoning: 'r' });
  });

  it('treats an unclosed think block at the end as reasoning', () => {
    expect(run(['<think>still thinking'])).toEqual({ content: '', reasoning: 'still thinking' });
  });

  it('releases a held-back "<" that turns out not to be a tag', () => {
    expect(run(['a <', ' b'])).toEqual({ content: 'a < b', reasoning: '' });
  });

  it('releases a held-back partial tag at the end of the stream', () => {
    expect(run(['answer <thi'])).toEqual({ content: 'answer <thi', reasoning: '' });
  });

  it('streams content before the stream ends', () => {
    const s = new ThinkSplitter();
    expect(s.push('<think>r</think>Hello')).toEqual({ content: 'Hello', reasoning: 'r' });
  });
});
