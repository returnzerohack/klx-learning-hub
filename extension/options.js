import { getSettings, originPattern, saveSettings } from "./shared.js";

const ALL = ["http://*/*", "https://*/*"];
const $ = (id) => document.getElementById(id);

getSettings().then(({ hub, floating }) => { $("hub").value = hub; $("floating").checked = floating; });

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  let hub;
  try { hub = new URL($("hub").value.trim()).origin; } catch { $("msg").textContent = "Enter a valid address."; return; }
  const before = await getSettings();
  const wantFloating = $("floating").checked;
  const origins = wantFloating ? ALL : [originPattern(hub)];
  const granted = await chrome.permissions.request({ origins }).catch(() => false);
  if (!granted) { $("msg").textContent = "Chrome didn't grant access, so nothing was changed."; return; }
  await saveSettings({ hub, floating: wantFloating, ...(hub !== before.hub ? { session: null } : {}) });
  $("msg").textContent = hub !== before.hub ? "Saved. Sign in again in the companion for the new hub." : "Saved.";
});
