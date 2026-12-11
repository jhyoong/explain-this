interface KeyInfo {
  key: string;
  shiftKey: boolean;
  /** True while an IME (Chinese, Japanese, Korean input) is composing text. */
  isComposing: boolean;
}

/** Esc closes the panel, except when it cancels an IME composition. */
export function isCloseKey(e: KeyInfo): boolean {
  return e.key === 'Escape' && !e.isComposing;
}

/** Enter sends; Shift+Enter adds a new line; Enter that confirms an IME composition does nothing. */
export function isSendKey(e: KeyInfo): boolean {
  return e.key === 'Enter' && !e.shiftKey && !e.isComposing;
}
