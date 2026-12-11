import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

export default defineBackground(() => {
  // The toolbar button has no popup. Clicking it opens the settings.
  browser.action.onClicked.addListener(() => {
    void browser.runtime.openOptionsPage();
  });
});
