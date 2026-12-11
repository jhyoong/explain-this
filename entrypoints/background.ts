import { browser, type Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { LlmError, permissionError } from '../lib/errors';
import { resolveModel, streamChat } from '../lib/llm';
import {
  MENU_ID,
  PANEL_SCRIPT,
  PORT_NAME,
  isOpenOptionsMessage,
  isPortRequest,
  newRequestId,
  type ExplainAck,
  type ExplainMessage,
  type PortRequest,
  type PortResponse,
} from '../lib/messages';
import { loadApiKey, loadSettings, originPattern } from '../lib/settings';

const ACTION_TITLE = 'Explain This settings';

export default defineBackground(() => {
  // Recreate the menu every time the background starts, not only on install.
  // Firefox has lost menus created only in onInstalled.
  void registerMenu();

  browser.contextMenus.onClicked.addListener((info, tab) => {
    void handleMenuClick(info, tab);
  });

  // The toolbar button has no popup. Clicking it opens the settings.
  browser.action.onClicked.addListener(() => {
    void browser.runtime.openOptionsPage();
  });

  browser.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== browser.runtime.id) return;
    if (isOpenOptionsMessage(message)) void browser.runtime.openOptionsPage();
  });

  browser.runtime.onConnect.addListener(handlePort);
});

async function registerMenu() {
  await browser.contextMenus.removeAll();
  browser.contextMenus.create({ id: MENU_ID, title: 'Explain this', contexts: ['selection'] });
}

async function handleMenuClick(info: Browser.contextMenus.OnClickData, tab?: Browser.tabs.Tab) {
  if (info.menuItemId !== MENU_ID || tab?.id === undefined || tab.id < 0) return;
  const tabId = tab.id;
  const message: ExplainMessage = {
    type: 'explain',
    requestId: newRequestId(),
    selectionText: info.selectionText ?? '',
  };

  // An open panel handles the message itself. Injecting again would make WXT
  // invalidate the running script and close the panel.
  if (await sendToPanel(tabId, message)) return;

  try {
    // The menu click grants activeTab, which allows this injection.
    await browser.scripting.executeScript({ target: { tabId }, files: [PANEL_SCRIPT] });
  } catch {
    await flagRestrictedPage(tabId);
    return;
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    if (await sendToPanel(tabId, message)) return;
    await sleep(100);
  }
  await flagRestrictedPage(tabId);
}

/** Send to the top frame's panel. True if it acknowledged. */
async function sendToPanel(tabId: number, message: ExplainMessage): Promise<boolean> {
  try {
    const reply = (await browser.tabs.sendMessage(tabId, message, { frameId: 0 })) as ExplainAck | undefined;
    return reply?.ok === true;
  } catch {
    return false;
  }
}

async function flagRestrictedPage(tabId: number) {
  try {
    await browser.action.setBadgeText({ tabId, text: '!' });
    await browser.action.setTitle({ tabId, title: "Can't run on this page" });
    await sleep(4000);
    await browser.action.setBadgeText({ tabId, text: '' });
    await browser.action.setTitle({ tabId, title: ACTION_TITLE });
  } catch {
    // The tab was closed.
  }
}

// LLM requests. All of them run here: content scripts can't call the server
// directly, and the background never takes a URL from the panel.

type StartRequest = Extract<PortRequest, { type: 'start' }>;
type Post = (message: PortResponse) => void;

function handlePort(port: Browser.runtime.Port) {
  if (port.name !== PORT_NAME || port.sender?.id !== browser.runtime.id) return;

  let active: { requestId: string; controller: AbortController } | null = null;
  let connected = true;
  const post: Post = (message) => {
    if (!connected) return;
    try {
      port.postMessage(message);
    } catch {
      connected = false;
    }
  };

  port.onMessage.addListener((message: unknown) => {
    if (!isPortRequest(message)) return;
    if (message.type === 'start') {
      // One active request per panel.
      active?.controller.abort();
      const controller = new AbortController();
      active = { requestId: message.requestId, controller };
      void runChat(message, controller.signal, post);
    } else if (message.type === 'stop') {
      if (active?.requestId === message.requestId) active.controller.abort();
    }
    // "ping" needs no reply. Receiving it keeps Chrome's service worker awake.
  });

  // Panel closed, tab navigated or tab closed: stop generating.
  port.onDisconnect.addListener(() => {
    connected = false;
    active?.controller.abort();
  });
}

async function runChat(message: StartRequest, signal: AbortSignal, post: Post) {
  const { requestId } = message;
  try {
    const [settings, apiKey] = await Promise.all([loadSettings(), loadApiKey()]);
    if (!(await browser.permissions.contains({ origins: [originPattern(settings.baseUrl)] }))) {
      throw permissionError(new URL(settings.baseUrl).origin);
    }
    const endpoint = { baseUrl: settings.baseUrl, apiKey };
    const model = await resolveModel(endpoint, settings.model, signal);
    const { finishReason } = await streamChat({
      endpoint,
      model,
      messages: message.messages,
      maxTokens: settings.maxAnswerTokens,
      temperature: settings.temperature,
      signal,
      onDelta: (delta) => post({ type: 'delta', requestId, ...delta }),
    });
    post({ type: 'done', requestId, finishReason });
  } catch (err) {
    const error =
      err instanceof LlmError ? err : new LlmError('server', err instanceof Error ? err.message : String(err));
    post({ type: 'error', requestId, kind: error.kind, message: error.message, status: error.status });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
