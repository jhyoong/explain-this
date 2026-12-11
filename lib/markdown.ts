import DOMPurify from 'dompurify';
import { Marked } from 'marked';

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const marked = new Marked({
  gfm: true,
  renderer: {
    code({ text }) {
      return `<div class="code-block"><button type="button" class="copy-code">Copy</button><pre><code>${escapeHtml(text)}</code></pre></div>`;
    },
    // Raw HTML in a reply, block or inline, is shown as text and never used as HTML.
    html({ text }) {
      return escapeHtml(text);
    },
  },
});

let hookAdded = false;

/**
 * Markdown to sanitized HTML. Page text is untrusted and can steer the model,
 * so raw HTML in replies is shown as text, and the result is always sanitized.
 * Images, media, inline styles and background attributes are removed because
 * they load URLs by themselves, which could leak page content.
 */
export function renderMarkdown(markdown: string): string {
  if (!hookAdded) {
    DOMPurify.addHook('afterSanitizeAttributes', (node) => {
      if (node.tagName === 'A') {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
    });
    hookAdded = true;
  }
  const html = marked.parse(markdown, { async: false });
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: ['img', 'picture', 'source', 'video', 'audio', 'track', 'svg', 'math', 'form', 'input', 'style'],
    FORBID_ATTR: ['style', 'srcset', 'background'],
  });
}
