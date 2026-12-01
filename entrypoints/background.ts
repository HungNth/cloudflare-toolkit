import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";

export default defineBackground(() => {
  const dashboardUrl = browser.runtime.getURL("/options.html");
  let pendingLaunch = Promise.resolve();

  browser.action.onClicked.addListener(() => {
    pendingLaunch = pendingLaunch.then(async () => {
      const [dashboard] = await browser.tabs.query({ url: dashboardUrl });
      if (dashboard?.id !== undefined) {
        const active = await browser.tabs.update(dashboard.id, { active: true });
        await browser.windows.update(active?.windowId ?? dashboard.windowId, { focused: true });
        // An unlocked or still-loading dashboard may have no Vault screen listening.
        void browser.runtime.sendMessage({ type: "focus-vault-password", tabId: dashboard.id }).catch(() => {});
      } else {
        await browser.tabs.create({ url: dashboardUrl });
      }
    }).catch(console.error);
  });
});
