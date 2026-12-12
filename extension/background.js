// Opens the side panel from the toolbar button, the context menu and the floating mascot,
// and (when enabled in the options) shows the floating mascot on web pages.
import { saveSettings } from "./shared.js";

const FLOAT_ID = "returnzero-floating";

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  chrome.contextMenus.create({ id: "ask", title: "Ask ReturnZero about “%s”", contexts: ["selection"] });
  chrome.contextMenus.create({ id: "open", title: "Open ReturnZero", contexts: ["page", "action"] });
  await syncFloating();
});
chrome.runtime.onStartup.addListener(syncFloating);

async function openPanel(tab) {
  try {
    await chrome.sidePanel.open(tab?.id ? { tabId: tab.id } : { windowId: tab.windowId });
  } catch {
    // Older Chrome or no user gesture: open the same page in a small window instead.
    await chrome.windows.create({ url: chrome.runtime.getURL("sidepanel.html?window=1"), type: "popup", width: 420, height: 720 });
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "ask" && info.selectionText) {
    await saveSettings({ pendingQuestion: info.selectionText.trim().slice(0, 1500) });
  }
  await openPanel(tab);
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === "open-panel" && sender.tab) {
    openPanel(sender.tab).then(() => reply({ ok: true }));
    return true;
  }
  return false;
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && "floating" in changes) syncFloating();
});

/** Registers the floating mascot on pages only when the user enabled it and granted site access. */
async function syncFloating() {
  const { floating } = await chrome.storage.local.get("floating");
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [FLOAT_ID] }).catch(() => []);
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [FLOAT_ID] });
  if (!floating) return;
  const granted = await chrome.permissions.contains({ origins: ["http://*/*", "https://*/*"] });
  if (!granted) return;
  await chrome.scripting.registerContentScripts([{
    id: FLOAT_ID, js: ["floating.js"], matches: ["http://*/*", "https://*/*"], runAt: "document_idle", persistAcrossSessions: true,
  }]);
}
