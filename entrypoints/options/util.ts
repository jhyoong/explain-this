import { LlmError } from '../../lib/errors';

export function isHttpUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** An error as text for the Options page, with a hint when the base URL lacks /v1. */
export function describeError(err: unknown, baseUrl: string): string {
  if (err instanceof LlmError) {
    if (err.kind === 'not_found' && !/\/v1$/.test(baseUrl)) {
      return `${err.message} Try adding /v1 to the end of the base URL.`;
    }
    return err.message;
  }
  return String(err);
}
