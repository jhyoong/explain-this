import { describe, expect, it } from 'vitest';
import { chatUrl, parseModelList } from '../lib/llm';

describe('parseModelList', () => {
  it('reads data[].id', () => {
    const json = { object: 'list', data: [{ id: 'qwen3-8b' }, { id: 'gemma-3' }] };
    expect(parseModelList(json)).toEqual(['qwen3-8b', 'gemma-3']);
  });

  it('skips entries without a string id', () => {
    expect(parseModelList({ data: [{ id: 'a' }, { name: 'b' }, null] })).toEqual(['a']);
  });

  it('returns an empty list for an unexpected shape', () => {
    expect(parseModelList({ models: [] })).toEqual([]);
    expect(parseModelList(null)).toEqual([]);
  });
});

describe('chatUrl', () => {
  it('strips a trailing slash from the base URL', () => {
    expect(chatUrl('http://localhost:8080/v1/')).toBe('http://localhost:8080/v1/chat/completions');
  });
});
