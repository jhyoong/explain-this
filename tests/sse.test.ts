import { describe, expect, it } from 'vitest';
import { SSEDecoder, parseCompletion } from '../lib/sse';

const chunk = (delta: object, finish: string | null = null) =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;

describe('SSEDecoder', () => {
  it('parses content deltas', () => {
    const d = new SSEDecoder();
    expect(d.push(chunk({ content: 'Hel' }) + chunk({ content: 'lo' }))).toEqual([
      { content: 'Hel' },
      { content: 'lo' },
    ]);
  });

  it('buffers a line split across chunks', () => {
    const d = new SSEDecoder();
    const line = chunk({ content: 'split' });
    expect(d.push(line.slice(0, 15))).toEqual([]);
    expect(d.push(line.slice(15))).toEqual([{ content: 'split' }]);
  });

  it('handles CRLF line endings', () => {
    const d = new SSEDecoder();
    expect(d.push(chunk({ content: 'a' }).replace(/\n/g, '\r\n'))).toEqual([{ content: 'a' }]);
  });

  it('ignores comments, keep-alives and other fields', () => {
    const d = new SSEDecoder();
    expect(d.push(': keep-alive\n\nevent: message\nid: 1\n' + chunk({ content: 'x' }))).toEqual([{ content: 'x' }]);
  });

  it('accepts data: without a space', () => {
    const d = new SSEDecoder();
    expect(d.push('data:{"choices":[{"delta":{"content":"y"}}]}\n')).toEqual([{ content: 'y' }]);
  });

  it('stops at [DONE] and ignores anything after it', () => {
    const d = new SSEDecoder();
    expect(d.push(chunk({ content: 'a' }) + 'data: [DONE]\n\n' + chunk({ content: 'b' }))).toEqual([{ content: 'a' }]);
    expect(d.done).toBe(true);
  });

  it('records the finish reason', () => {
    const d = new SSEDecoder();
    expect(d.push(chunk({}, 'length'))).toEqual([{ finishReason: 'length' }]);
  });

  it('turns an error chunk into an error', () => {
    const d = new SSEDecoder();
    expect(d.push('data: {"error":{"message":"out of memory","code":500}}\n\n')).toEqual([{ error: 'out of memory' }]);
  });

  it('accepts an error given as a string', () => {
    const d = new SSEDecoder();
    expect(d.push('data: {"error":"bad things"}\n\n')).toEqual([{ error: 'bad things' }]);
  });

  it('reads reasoning from reasoning_content', () => {
    const d = new SSEDecoder();
    expect(d.push(chunk({ reasoning_content: 'hmm' }))).toEqual([{ reasoning: 'hmm' }]);
  });

  it('reads reasoning from reasoning', () => {
    const d = new SSEDecoder();
    expect(d.push(chunk({ reasoning: 'hmm' }))).toEqual([{ reasoning: 'hmm' }]);
  });

  it('skips chunks with nothing in them, such as the role-only first chunk', () => {
    const d = new SSEDecoder();
    expect(d.push(chunk({ role: 'assistant', content: '' }))).toEqual([]);
  });

  it('parses a final line without a trailing newline at the end', () => {
    const d = new SSEDecoder();
    expect(d.push('data: {"choices":[{"delta":{"content":"z"}}]}')).toEqual([]);
    expect(d.end()).toEqual([{ content: 'z' }]);
  });

  it('ignores lines that are not valid JSON', () => {
    const d = new SSEDecoder();
    expect(d.push('data: {not json\n\n')).toEqual([]);
  });
});

describe('parseCompletion', () => {
  it('reads a non-streaming response', () => {
    const json = {
      choices: [{ message: { role: 'assistant', content: 'Hi', reasoning_content: 'think' }, finish_reason: 'stop' }],
    };
    expect(parseCompletion(json)).toEqual({ content: 'Hi', reasoning: 'think', finishReason: 'stop' });
  });

  it('reads an error response', () => {
    expect(parseCompletion({ error: { message: 'nope' } })).toEqual({ error: 'nope' });
  });
});
