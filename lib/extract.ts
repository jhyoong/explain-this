import { Readability } from '@mozilla/readability';
import { findAnchor } from './trim';

export const MIN_MAIN_CONTENT_CHARS = 500;

/**
 * Trim trailing spaces on each line, collapse runs of spaces and tabs, and
 * collapse 3 or more newlines into 2.
 */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t ]+/g, ' ')
    .replace(/ +\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIELDSET',
  'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR',
  'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TR', 'UL',
]);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

/**
 * Text of a detached element with blank lines between blocks. innerText needs
 * layout, which a detached element does not have, and textContent loses
 * paragraph breaks.
 */
export function blockText(root: Node): string {
  const out: string[] = [];
  const atLineStart = () => out.length === 0 || /\n$/.test(out[out.length - 1] ?? '');

  const walk = (node: Node, inPre: boolean) => {
    if (node.nodeType === TEXT_NODE) {
      let text = node.textContent ?? '';
      if (!inPre) {
        text = text.replace(/\s+/g, ' ');
        if (atLineStart()) text = text.trimStart();
      }
      if (text) out.push(text);
      return;
    }
    if (node.nodeType !== ELEMENT_NODE) return;
    const tag = (node as Element).tagName;
    if (SKIP_TAGS.has(tag)) return;
    if (tag === 'BR') {
      out.push('\n');
      return;
    }
    const block = BLOCK_TAGS.has(tag);
    if (block) out.push('\n\n');
    if (tag === 'TD' || tag === 'TH') out.push(' ');
    for (const child of Array.from(node.childNodes)) walk(child, inPre || tag === 'PRE');
    if (block) out.push('\n\n');
  };

  walk(root, false);
  return out.join('');
}

/** Main content via Readability on a clone of the document, or null if none was found. */
export function readMainContent(doc: Document): string | null {
  const clone = doc.cloneNode(true) as Document;
  const article = new Readability<Node>(clone, { serializer: (el) => el }).parse();
  if (!article?.content) return null;
  const text = normalizeText(blockText(article.content));
  return text || null;
}

/** Main content is used only if it is long enough and contains the selection. */
export function useMainContent(mainText: string | null, selection: string, relativePos: number): boolean {
  if (!mainText || mainText.length < MIN_MAIN_CONTENT_CHARS) return false;
  return findAnchor(mainText, selection, relativePos).found;
}

/** Visible text of the page. The panel is mounted outside <body>, so it is not included. */
export function readFullPage(doc: Document): string {
  return normalizeText(doc.body?.innerText ?? '');
}

export interface SelectionInfo {
  text: string;
  /** Where the selection starts, from 0 (top of the page) to 1 (end). */
  relativePos: number;
}

/**
 * The current selection. window.getSelection() keeps line breaks; the menu's
 * selectionText is the fallback (for example inside an input or textarea).
 */
export function readSelection(fallbackText: string): SelectionInfo {
  const sel = window.getSelection();
  let text = sel?.toString() ?? '';
  if (!text.trim()) text = fallbackText;

  let relativePos = 0.5;
  if (sel && sel.rangeCount > 0 && document.body) {
    try {
      const range = sel.getRangeAt(0);
      const before = document.createRange();
      before.setStart(document.body, 0);
      before.setEnd(range.startContainer, range.startOffset);
      const total = document.body.textContent?.length ?? 0;
      if (total > 0) relativePos = Math.min(1, before.toString().length / total);
    } catch {
      // The selection is outside <body>. Keep the middle of the page.
    }
  }
  return { text: normalizeText(text), relativePos };
}

export interface PageText {
  text: string;
  mode: 'full' | 'main';
  /** True when main content was asked for but the full page was used. */
  fallbackUsed: boolean;
}

export function readPageText(mode: 'full' | 'main', selection: SelectionInfo): PageText {
  if (mode === 'main') {
    const main = readMainContent(document);
    if (useMainContent(main, selection.text, selection.relativePos)) {
      return { text: main!, mode: 'main', fallbackUsed: false };
    }
    return { text: readFullPage(document), mode: 'full', fallbackUsed: true };
  }
  return { text: readFullPage(document), mode: 'full', fallbackUsed: false };
}
