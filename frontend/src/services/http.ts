"use client";

import type { SessionUser } from "@/types/api";

/** The session itself is an httpOnly cookie that page scripts can't read (so XSS can't steal it).
 *  Only the signed-in person's display profile is cached here, to render the shell instantly. */
const KEY = "klx.user";
const LEGACY = "klx.session"; // held a bearer token before; removed on sight

export interface StoredSession {
  user: SessionUser;
}

export function getSession(): StoredSession | null {
  if (typeof window === "undefined") return null;
  try {
    window.localStorage.removeItem(LEGACY);
    const raw = window.localStorage.getItem(KEY);
    return raw ? { user: JSON.parse(raw) as SessionUser } : null;
  } catch {
    return null;
  }
}

export function setSession(s: StoredSession | null) {
  try {
    if (s) window.localStorage.setItem(KEY, JSON.stringify(s.user));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: the profile is fetched again from /api/auth/me */
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function detail(body: unknown, fallback: string): string {
  if (body && typeof body === "object" && "detail" in body) {
    const d = (body as { detail: unknown }).detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d)) return d.map((x) => (x && typeof x === "object" && "msg" in x ? String((x as { msg: string }).msg) : String(x))).join("; ");
  }
  return fallback;
}

/** Sent on every call. Cross-site pages can't add custom headers without a CORS preflight, which the
 *  API refuses, so this header proves the request came from this app (CSRF protection for the cookie). */
function authHeaders(): Record<string, string> {
  return { "X-KLX-CSRF": "1" };
}

/** Paths where a 401 is an answer for the form (wrong password), not an expired session. */
const AUTH_FORMS = ["/api/auth/login", "/api/auth/setup", "/api/auth/password"];

export function loginUrl(reason?: "expired" | "signed-out"): string {
  const here = typeof window === "undefined" ? "/" : window.location.pathname + window.location.search;
  const q = new URLSearchParams();
  if (here && here !== "/" && !here.startsWith("/login")) q.set("next", here);
  if (reason) q.set("reason", reason);
  const qs = q.toString();
  return `/login${qs ? `?${qs}` : ""}`;
}

function onUnauthorized(status: number, path: string) {
  if (status !== 401 || typeof window === "undefined" || AUTH_FORMS.some((p) => path.startsWith(p))) return;
  if (window.location.pathname.startsWith("/login") || window.location.pathname.startsWith("/setup-password")) return;
  setSession(null);
  window.location.href = loginUrl("expired");
}

/** Only same-site paths are accepted as a post-login destination (no open redirect). */
export function safeNext(next: string | null | undefined, fallback: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.startsWith("/login")) return fallback;
  return next;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const headers = authHeaders();
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, { method: opts.method || (body ? "POST" : "GET"), headers, body, credentials: "same-origin" });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  if (!res.ok) {
    onUnauthorized(res.status, path);
    throw new ApiError(res.status, detail(parsed, `${res.status} ${res.statusText}`));
  }
  return parsed as T;
}

/** Multipart upload with progress events (fetch has no upload progress). */
export function upload<T = unknown>(path: string, form: FormData, onProgress?: (pct: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", path);
    for (const [k, v] of Object.entries(authHeaders())) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let parsed: unknown = null;
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        parsed = xhr.responseText;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(parsed as T);
      else {
        onUnauthorized(xhr.status, path);
        reject(new ApiError(xhr.status, detail(parsed, `${xhr.status} ${xhr.statusText}`)));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "Network error: the API could not be reached."));
    xhr.send(form);
  });
}

export async function download(path: string, filename: string) {
  const res = await fetch(path, { headers: authHeaders(), credentials: "same-origin" });
  if (!res.ok) throw new ApiError(res.status, `Download failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
