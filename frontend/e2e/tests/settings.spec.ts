/**
 * Rules and parameters: Training changes a business rule, the change persists and is audited, defaults can be
 * restored; boundary and invalid values are refused; other roles only read.
 */
import { test, expect, heading, toast } from "../support/test";
import { data } from "../support/data";

const { settings: fx } = data;

test.describe("Training edits business rules", () => {
  test("a changed warning window is saved, survives a reload, is audited and can be reset to defaults", async ({ page, signIn, apiAs }) => {
    const w = fx.warningWindowLong;
    await signIn("Training");
    await page.goto("/settings");
    await expect(heading(page, "Rules and parameters")).toBeVisible();

    const field = page.getByLabel(w.label);
    await expect(field).toHaveValue(w.default);
    await field.fill(w.changed);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page, `Saved ${w.key}.`)).toBeVisible();

    await page.reload();
    await expect(page.getByLabel(w.label)).toHaveValue(w.changed);
    await expect(page.getByText(/Last changed by pedro\.almeida\.luar/)).toBeVisible();

    const training = await apiAs("Training");
    expect((await training.json<any>("/api/settings")).values[w.key]).toBe(Number(w.changed));
    const audit = await training.json<{ items: { action: string; after: any }[] }>("/api/audit?action=config.updated");
    expect(audit.items.length).toBeGreaterThan(0);

    await page.getByRole("button", { name: "Restore defaults" }).click();
    await expect(toast(page, /Defaults restored \(.*warning_window_long_days.*\)\./)).toBeVisible();
    await expect(page.getByLabel(w.label)).toHaveValue(w.default);
    expect((await training.json<any>("/api/settings")).values[w.key]).toBe(Number(w.default));
  });

  test("zero is accepted at the boundary, a negative value is refused", async ({ page, signIn, apiAs }) => {
    const r = fx.warningWindowShort;
    await signIn("Training");
    await page.goto("/settings");

    await page.getByLabel(r.label).fill(r.negative);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page, r.negativeError)).toBeVisible();
    const training = await apiAs("Training");
    expect((await training.json<any>("/api/settings")).values[r.key]).toBe(Number(r.default));

    await page.getByLabel(r.label).fill(r.boundaryZero);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page, `Saved ${r.key}.`)).toBeVisible();
    expect((await training.json<any>("/api/settings")).values[r.key]).toBe(0);
  });

  test("invalid JSON and an unchanged form are explained without saving", async ({ page, signIn }) => {
    let saves = 0;
    page.on("request", (req) => { if (req.method() === "PUT" && req.url().endsWith("/api/settings")) saves++; });
    await signIn("Training");
    await page.goto("/settings");

    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Nothing changed.")).toBeVisible();

    await page.getByRole("textbox", { name: fx.invalidJson.label }).fill(fx.invalidJson.value);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("One of the JSON fields is not valid JSON.")).toBeVisible();
    expect(saves).toBe(0);
  });
});

test.describe("other roles", () => {
  test("an employee can read the rules but not change them", { tag: "@mobile" }, async ({ page, signIn, apiAs }) => {
    await signIn("Employee");
    await page.goto("/settings");
    await expect(page.getByText("Read only: only a Training session can change parameters.")).toBeVisible();
    await expect(page.getByLabel(fx.warningWindowLong.label)).toBeDisabled();
    await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);

    const employee = await apiAs("Employee");
    expect((await employee.put("/api/settings", { [fx.warningWindowLong.key]: Number(fx.warningWindowLong.changed) })).status()).toBe(403);
  });
});
