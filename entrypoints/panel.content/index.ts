import { mount, unmount } from 'svelte';
import { browser } from 'wxt/browser';
import {
  createShadowRootUi,
  type ShadowRootContentScriptUi,
} from 'wxt/utils/content-script-ui/shadow-root';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { readSelection, type SelectionInfo } from '../../lib/extract';
import { isExplainMessage, isReadMessage, type ExplainAck } from '../../lib/messages';
import { clampRect, defaultRect, loadPanelRect, viewportSize, type PanelRect } from '../../lib/settings';
import Panel from './Panel.svelte';
import Reader from './Reader.svelte';
// Inlined, because a script injected at runtime has no page match for fetching its CSS file.
import panelCss from './panel.css?inline';
import readerCss from './reader.css?inline';

type App = ReturnType<typeof mount>;

interface ReaderProps {
  text: string;
  onClose: () => void;
}

interface PanelProps {
  requestId: string;
  selection: SelectionInfo;
  initialRect: PanelRect;
  onClose: () => void;
}

export default defineContentScript({
  // Injected by the background only when the menu item is clicked.
  registration: 'runtime',
  cssInjectionMode: 'manual',

  main(ctx) {
    let props: PanelProps | null = null;
    let uiPromise: Promise<ShadowRootContentScriptUi<App>> | null = null;
    let openCount = 0;
    let readerProps: ReaderProps | null = null;
    let readerPromise: Promise<ShadowRootContentScriptUi<App>> | null = null;
    let readerCount = 0;

    // Registered before any async setup, so the first acknowledgement works.
    const onMessage = (message: unknown, _sender: unknown, sendResponse: (reply: ExplainAck) => void) => {
      if (isExplainMessage(message)) {
        sendResponse({ ok: true });
        // Read the selection now, before the panel takes focus.
        const selection = readSelection(message.selectionText);
        void open(message.requestId, selection);
      } else if (isReadMessage(message)) {
        sendResponse({ ok: true });
        void openReader(readSelection(message.selectionText).text);
      }
    };
    browser.runtime.onMessage.addListener(onMessage);
    ctx.onInvalidated(() => browser.runtime.onMessage.removeListener(onMessage));

    function createUi() {
      return createShadowRootUi<App>(ctx, {
        name: 'explain-this-panel',
        mode: 'closed',
        css: panelCss,
        position: 'inline',
        // Outside <body>: the panel's text is never part of body.innerText, and
        // transforms on <body> can't break the panel's fixed positioning.
        anchor: document.documentElement,
        append: 'last',
        // Stop keydown, keyup and keypress leaving the panel, so page shortcuts don't fire.
        isolateEvents: true,
        onMount: (container) => mount(Panel, { target: container, props: props! }),
        onRemove: (app) => {
          if (app) void unmount(app);
        },
      });
    }

    async function open(requestId: string, selection: SelectionInfo) {
      const thisOpen = ++openCount;
      uiPromise ??= createUi();
      const [ui, savedRect] = await Promise.all([uiPromise, loadPanelRect()]);
      if (thisOpen !== openCount) return; // A newer "Explain this" arrived meanwhile.
      const [width, height] = viewportSize(document, window);
      props = {
        requestId,
        selection,
        initialRect: savedRect ? clampRect(savedRect, width, height) : defaultRect(width, height),
        onClose: close,
      };
      // Remounting discards any open chat; unmounting the old panel stops its request.
      ui.remove();
      ui.mount();
    }

    function close() {
      void uiPromise?.then((ui) => ui.remove());
    }

    // "Read this": a speaker icon that plays the selection. Independent of the panel.

    function createReaderUi() {
      return createShadowRootUi<App>(ctx, {
        name: 'explain-this-reader',
        mode: 'closed',
        css: readerCss,
        position: 'inline',
        anchor: document.documentElement,
        append: 'last',
        isolateEvents: true,
        onMount: (container) => mount(Reader, { target: container, props: readerProps! }),
        onRemove: (app) => {
          if (app) void unmount(app);
        },
      });
    }

    async function openReader(text: string) {
      const thisOpen = ++readerCount;
      readerPromise ??= createReaderUi();
      const ui = await readerPromise;
      if (thisOpen !== readerCount) return; // A newer "Read this" arrived meanwhile.
      readerProps = { text, onClose: closeReader };
      // Unmounting the old reader stops its audio.
      ui.remove();
      ui.mount();
    }

    function closeReader() {
      void readerPromise?.then((ui) => ui.remove());
    }
  },
});
