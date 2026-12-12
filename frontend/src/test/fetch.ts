import { vi } from "vitest";

type Handler = (url: string, init: RequestInit) => { status?: number; body?: unknown } | undefined;

/** Replace fetch with a router of canned JSON answers; returns the mock to inspect calls. */
export function mockFetch(handler: Handler) {
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const r = handler(url, init) ?? { status: 404, body: { detail: `no mock for ${url}` } };
    const status = r.status ?? 200;
    return new Response(r.body === undefined ? "" : JSON.stringify(r.body), { status, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

export function bodyOf(init: RequestInit | undefined): Record<string, unknown> {
  return init?.body ? JSON.parse(String(init.body)) : {};
}
