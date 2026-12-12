import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, getSession, safeNext, setSession } from "./http";
import { mockFetch } from "@/test/fetch";

const user = { email: "a@b.c", role: "Employee" as const, person_id: "P1", name: "A B" };

function setLocation(path: string) {
  // jsdom's location is read-only; swap in a writable stand-in for redirect checks
  const loc = { pathname: path.split("?")[0], search: path.includes("?") ? `?${path.split("?")[1]}` : "", href: path };
  vi.stubGlobal("location", loc);
  Object.defineProperty(window, "location", { value: loc, configurable: true, writable: true });
  return loc;
}

describe("safeNext (no open redirects)", () => {
  it.each([
    ["/people/P1?tab=history", "/people/P1?tab=history"],
    ["https://evil.example", "/dashboard"],
    ["//evil.example", "/dashboard"],
    ["/\\evil.example", "/dashboard"],
    ["/login?next=/x", "/dashboard"],
    [null, "/dashboard"],
  ])("%s -> %s", (input, out) => expect(safeNext(input, "/dashboard")).toBe(out));
});

describe("session storage", () => {
  it("keeps only the profile and drops the old bearer token", () => {
    localStorage.setItem("klx.session", JSON.stringify({ token: "secret", user }));
    expect(getSession()).toBeNull();
    expect(localStorage.getItem("klx.session")).toBeNull();
    setSession({ user });
    expect(getSession()?.user.email).toBe("a@b.c");
    expect(localStorage.getItem("klx.user")).not.toContain("token");
  });
});

describe("api()", () => {
  beforeEach(() => setLocation("/people?q=ana"));

  it("sends the CSRF header and same-origin cookies, never an Authorization header", async () => {
    const f = mockFetch(() => ({ body: { ok: true } }));
    await api("/api/people", { body: { a: 1 } });
    const init = f.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers["X-KLX-CSRF"]).toBe("1");
    expect(headers.Authorization).toBeUndefined();
    expect(init.credentials).toBe("same-origin");
    expect(init.method).toBe("POST");
  });

  it("sends an expired session back to sign-in, remembering the page", async () => {
    setSession({ user });
    const loc = setLocation("/people?q=ana");
    mockFetch(() => ({ status: 401, body: { detail: "Your session has expired. Sign in again." } }));
    await expect(api("/api/people")).rejects.toBeInstanceOf(ApiError);
    expect(loc.href).toBe("/login?next=%2Fpeople%3Fq%3Dana&reason=expired");
    expect(getSession()).toBeNull();
  });

  it("treats 401 from the sign-in form as a form error, not a redirect", async () => {
    const loc = setLocation("/login");
    mockFetch(() => ({ status: 401, body: { detail: "Wrong email or password." } }));
    await expect(api("/api/auth/login", { body: {} })).rejects.toThrow("Wrong email or password.");
    expect(loc.href).toBe("/login");
  });

  it("joins validation messages", async () => {
    mockFetch(() => ({ status: 422, body: { detail: [{ msg: "field required" }, { msg: "too long" }] } }));
    await expect(api("/api/x")).rejects.toThrow("field required; too long");
  });
});
