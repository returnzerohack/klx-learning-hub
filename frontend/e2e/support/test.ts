/**
 * Shared Playwright fixtures.
 *
 * - Every test starts from the initialized baseline: the backend database is restored before the test runs.
 * - `signIn(role)` opens a real session through the API (same cookie as the sign-in page) for tests whose subject
 *   is not the sign-in form itself; `auth.spec.ts` covers the form.
 * - `apiAs(role)` is a separate, signed-in API client with its own cookie jar, for arranging data and for asserting
 *   server-side state next to what the user sees.
 * - `uiMode` pins the layout: "classic" (default) shows the page directly; "companion" keeps the app default
 *   (the ReturnZero companion covers the screen after sign-in); null leaves the browser storage untouched.
 */
import { test as base, expect, type APIRequestContext, type APIResponse, type Page } from "@playwright/test";
import { resetBackend } from "./backend";
import { BASE_URL } from "./env";
import type { Role } from "./data";

const CSRF = { "X-KLX-CSRF": "1" };

export interface SessionUser { email: string; role: Role; person_id: string; name: string }

export interface ApiClient {
  user: SessionUser;
  get: (url: string) => Promise<APIResponse>;
  post: (url: string, body?: unknown) => Promise<APIResponse>;
  put: (url: string, body?: unknown) => Promise<APIResponse>;
  json: <T = any>(url: string) => Promise<T>;
  raw: APIRequestContext;
}

interface Fixtures {
  uiMode: "classic" | "companion" | null;
  resetState: void;
  signIn: (role: Role, email?: string) => Promise<SessionUser>;
  apiAs: (role: Role, email?: string) => Promise<ApiClient>;
}

async function login(ctx: APIRequestContext, role: Role, email?: string): Promise<SessionUser> {
  const r = await ctx.post("/api/auth/login", { data: { role, ...(email ? { email } : {}) }, headers: CSRF });
  expect(r.status(), `demo sign-in as ${role}: ${await r.text()}`).toBe(200);
  return (await r.json()).user as SessionUser;
}

export const test = base.extend<Fixtures>({
  uiMode: ["classic", { option: true }],

  resetState: [async ({}, use) => {
    resetBackend();
    await use();
  }, { auto: true }],

  page: async ({ page, uiMode }, use) => {
    if (uiMode) {
      await page.addInitScript((mode) => {
        window.localStorage.setItem("klx.ui.mode", mode === "classic" ? "classic" : "mascot");
        window.localStorage.setItem("klx.ui.away", "0");
      }, uiMode);
    }
    await use(page);
  },

  signIn: async ({ page }, use) => {
    await use(async (role, email) => {
      // Switching person mid-test: drop the cached profile as the app's own sign-out does, so the next page
      // renders for the new session rather than briefly for the previous one.
      if (page.url().startsWith(BASE_URL)) await page.evaluate(() => window.localStorage.removeItem("klx.user"));
      return login(page.request, role, email);
    });
  },

  apiAs: async ({ playwright }, use) => {
    const opened: APIRequestContext[] = [];
    await use(async (role, email) => {
      const raw = await playwright.request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: CSRF });
      opened.push(raw);
      const user = await login(raw, role, email);
      return {
        user,
        raw,
        get: (url) => raw.get(url),
        post: (url, body) => raw.post(url, { data: body ?? {} }),
        put: (url, body) => raw.put(url, { data: body ?? {} }),
        json: async (url) => {
          const r = await raw.get(url);
          expect(r.ok(), `GET ${url} -> ${r.status()}`).toBeTruthy();
          return r.json();
        },
      };
    });
    for (const c of opened) await c.dispose();
  },
});

export { expect };

/** The sonner toast that confirms (or reports the failure of) the last action. */
export const toast = (page: Page, text: string | RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

/** The form's error banner (Next.js also renders an empty role="alert" route announcer, which is excluded). */
export const formAlert = (page: Page) => page.locator('[role="alert"]:not(#__next-route-announcer__)');

/** Main page heading (PageHeader renders the title as the page's h1). */
export const heading = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });

/** Picks an option in a Radix select rendered by SimpleSelect (trigger named by its aria-label). */
export async function chooseOption(page: Page, label: string, option: string) {
  await page.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/** Finds a row in a paginated DataTable, paging forward with "Next page" until it appears. */
export async function findRow(page: Page, text: string) {
  const row = page.getByRole("row").filter({ hasText: text });
  await expect(page.getByRole("row").nth(1)).toBeVisible(); // first data row rendered
  for (let i = 0; i < 50 && !(await row.isVisible()); i++) {
    const next = page.getByRole("button", { name: "Next page" });
    if (!(await next.isVisible()) || (await next.isDisabled())) break;
    await next.click();
  }
  await expect(row).toBeVisible();
  return row;
}

/** After a sign-in through the form the app opens the companion; switch to the classic layout as a user would. */
export async function switchToClassic(page: Page) {
  await page.getByRole("radio", { name: "Classic" }).filter({ visible: true }).first().click();
}
