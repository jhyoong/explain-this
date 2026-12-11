import { browser, type Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import {
  MENU_ID,
  PANEL_SCRIPT,
  isOpenOptionsMessage,
  type ExplainAck,
  type ExplainMessage,
} from '../lib/messages';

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
    requestId: crypto.randomUUID(),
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
