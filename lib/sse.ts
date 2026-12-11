/** One parsed piece of an OpenAI-compatible stream. Only fields that are present are set. */
export interface StreamDelta {
  content?: string;
  reasoning?: string;
  finishReason?: string;
  error?: string;
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null ? (value as Json) : null;
}

function errorText(error: unknown): string {
  if (typeof error === 'string') return error;
  const message = asObject(error)?.message;
  return typeof message === 'string' ? message : JSON.stringify(error);
}

function nonEmpty(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function compact(delta: StreamDelta): StreamDelta | null {
  const out: StreamDelta = {};
  for (const [key, value] of Object.entries(delta) as [keyof StreamDelta, string | undefined][]) {
    if (value !== undefined) out[key] = value;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Parse one streamed chunk: choices[0].delta plus finish_reason, or an error object. */
export function parseChunk(json: unknown): StreamDelta | null {
  const obj = asObject(json);
  if (!obj) return null;
  if (obj.error !== undefined && obj.error !== null) return { error: errorText(obj.error) };
  const choice = asObject((obj.choices as unknown[] | undefined)?.[0]);
  const delta = asObject(choice?.delta) ?? {};
  return compact({
    content: nonEmpty(delta.content),
    reasoning: nonEmpty(delta.reasoning_content) ?? nonEmpty(delta.reasoning),
    finishReason: nonEmpty(choice?.finish_reason),
  });
}

/** Parse a whole non-streaming response, for servers that ignore stream: true. */
export function parseCompletion(json: unknown): StreamDelta {
  const obj = asObject(json);
  if (obj?.error !== undefined && obj?.error !== null) return { error: errorText(obj.error) };
  const choice = asObject((obj?.choices as unknown[] | undefined)?.[0]);
  const message = asObject(choice?.message) ?? {};
  return (
    compact({
      content: nonEmpty(message.content),
      reasoning: nonEmpty(message.reasoning_content) ?? nonEmpty(message.reasoning),
      finishReason: nonEmpty(choice?.finish_reason),
    }) ?? {}
  );
}

/**
 * Turns text chunks of a server-sent event stream into deltas. Buffers
 * partial lines across chunks and stops at "data: [DONE]".
 */
export class SSEDecoder {
  private buffer = '';
  done = false;

  push(text: string): StreamDelta[] {
    if (this.done) return [];
    this.buffer += text;
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    return this.parseLines(lines);
  }

  /** Call when the stream ends, to parse a last line that had no newline. */
  end(): StreamDelta[] {
    if (this.done) return [];
    const rest = this.buffer;
    this.buffer = '';
    return this.parseLines([rest]);
  }

  private parseLines(lines: string[]): StreamDelta[] {
    const out: StreamDelta[] = [];
    for (const raw of lines) {
      const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
      if (!line.startsWith('data:')) continue; // blank lines, ": comments", event:, id:
      const data = line.slice(line.startsWith('data: ') ? 6 : 5).trim();
      if (data === '[DONE]') {
        this.done = true;
        break;
      }
      let json: unknown;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      const delta = parseChunk(json);
      if (delta) out.push(delta);
    }
    return out;
  }
}
