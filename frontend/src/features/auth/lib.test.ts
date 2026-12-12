import { describe, expect, it } from "vitest";
import { clearLocalUserData, describeDevice, homeFor, passwordChecks, passwordScore } from "./lib";

describe("password rules", () => {
  it("ticks each rule as it is met", () => {
    const ok = (pw: string) => Object.fromEntries(passwordChecks(pw, "ana.silva@example.invalid").map((c) => [c.id, c.ok]));
    expect(ok("short")).toEqual({ length: false, varied: true, personal: true });
    expect(ok("aaaaaaaaaaaaaa")).toMatchObject({ length: true, varied: false });
    expect(ok("silva-is-my-password")).toMatchObject({ personal: false });
    expect(ok("violet harbour trumpet")).toEqual({ length: true, varied: true, personal: true });
    expect(ok("")).toMatchObject({ personal: false }); // nothing typed yet is not "met"
  });

  it("scores length above complexity", () => {
    expect(passwordScore("")).toBe(0);
    expect(passwordScore("Ab1!")).toBe(0);
    expect(passwordScore("abcdefghijkl")).toBe(2);
    expect(passwordScore("violet harbour trumpet 9!")).toBe(4);
    expect(passwordScore("aaaaaaaaaaaaaaaaaaaaaa")).toBeLessThanOrEqual(1);
  });
});

describe("helpers", () => {
  it("routes Finance to requests and others to the dashboard", () => {
    expect(homeFor({ role: "Finance" })).toBe("/requests");
    expect(homeFor({ role: "Manager" })).toBe("/dashboard");
    expect(homeFor(null)).toBe("/dashboard");
  });

  it("names devices", () => {
    expect(describeDevice("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 Chrome/131 Safari/537.36", "web")).toBe("Chrome on macOS");
    expect(describeDevice("Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/133.0", "web")).toBe("Firefox on Windows");
    expect(describeDevice("python-httpx/0.27", "api")).toBe("API client");
  });

  it("clears only the signed-in person's data on sign-out", () => {
    localStorage.setItem("klx.user", "{}");
    localStorage.setItem("klx.session", "legacy-token");
    localStorage.setItem("klx.assistant.a@b.c.Training", "[]");
    localStorage.setItem("klx.sidebar.collapsed", "true");
    clearLocalUserData();
    expect(Object.keys(localStorage)).toEqual(["klx.sidebar.collapsed"]);
  });
});
