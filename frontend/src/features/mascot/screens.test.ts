import { describe, expect, it } from "vitest";
import { filterScreens, findScreen, matchScreen, screensFor } from "./screens";

describe("screens", () => {
  it("lists only screens the role may open", () => {
    const employee = screensFor("Employee").map((s) => s.href);
    expect(employee).toContain("/my-learning");
    expect(employee).not.toContain("/access");
    expect(screensFor("Training").map((s) => s.href)).toContain("/access");
  });

  it("understands 'open X' requests, within the role", () => {
    expect(matchScreen("open compliance", "Training")?.href).toBe("/compliance");
    expect(matchScreen("open access", "Employee")).toBeNull();
    expect(matchScreen("who is at risk?", "Training")).toBeNull();
  });

  it("finds and filters by name", () => {
    expect(findScreen("catalogue", "Employee")?.href).toBe("/catalogue");
    const items = screensFor("Training");
    expect(filterScreens(items, "").length).toBe(items.length);
    expect(filterScreens(items, "zzzz")).toEqual([]);
  });
});
