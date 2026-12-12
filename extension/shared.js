// Settings, session and API helpers shared by the side panel, the options page and the background worker.
export const DEFAULT_HUB = "http://localhost:3000";

export async function getSettings() {
  const s = await chrome.storage.local.get(["hub", "session", "floating"]);
  return { hub: (s.hub || DEFAULT_HUB).replace(/\/+$/, ""), session: s.session || null, floating: !!s.floating };
}

export async function saveSettings(patch) {
  await chrome.storage.local.set(patch);
}

/** Origin pattern for chrome.permissions, e.g. "https://hub.example.com/*". */
export function originPattern(hub) {
  const u = new URL(hub);
  return `${u.protocol}//${u.hostname}/*`;
}

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Calls the hub's API (the Next.js app proxies /api to the backend). */
export async function api(path, { method, body, form } = {}) {
  const { hub, session } = await getSettings();
  const headers = {};
  if (session?.token) headers.Authorization = `Bearer ${session.token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  let res;
  try {
    // Bearer token only: never ride on the hub's own cookie (the API refuses cookie POSTs without its CSRF header).
    res = await fetch(`${hub}${path}`, { method: method || (payload ? "POST" : "GET"), headers, body: payload, credentials: "omit" });
  } catch {
    throw new ApiError(0, `Can't reach ${hub}. Check the hub address in the settings.`);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    if (res.status === 401) await saveSettings({ session: null });
    const d = data && data.detail;
    const msg = typeof d === "string" ? d : Array.isArray(d) ? d.map((x) => x.msg || String(x)).join("; ") : `${res.status} ${res.statusText}`;
    throw new ApiError(res.status, msg);
  }
  return data;
}

/** Screens of the hub per role, mirroring the app's navigation. */
export const SCREENS = [
  { href: "/dashboard", label: "Overview", roles: ["Employee", "Manager", "Training"] },
  { href: "/catalogue", label: "Catalogue", roles: ["Employee", "Manager", "Training"] },
  { href: "/my-learning", label: "My learning", roles: ["Employee"] },
  { href: "/paths", label: "Learning paths", roles: ["Employee", "Manager", "Training"] },
  { href: "/requests", label: "Training requests", roles: ["Employee"] },
  { href: "/compliance", label: "Compliance center", roles: ["Employee", "Manager", "Training"] },
  { href: "/assignments", label: "Assignments", roles: ["Manager", "Training"] },
  { href: "/certifications", label: "Certifications", roles: ["Employee", "Manager", "Training"] },
  { href: "/people", label: "Employees", roles: ["Manager", "Training"] },
  { href: "/requests", label: "Approvals", roles: ["Manager", "Training", "Finance"] },
  { href: "/assistant", label: "Assistant", roles: ["Employee", "Manager", "Training", "Finance"] },
  { href: "/insights", label: "Insights", roles: ["Manager", "Training"] },
  { href: "/ifcam", label: "IFCAM center", roles: ["Training"] },
  { href: "/data-sources", label: "Data sources", roles: ["Training"] },
  { href: "/access", label: "Access & approvers", roles: ["Training"] },
  { href: "/audit", label: "Audit log", roles: ["Employee", "Manager", "Training", "Finance"] },
  { href: "/settings", label: "Settings", roles: ["Employee", "Manager", "Training", "Finance"] },
];
