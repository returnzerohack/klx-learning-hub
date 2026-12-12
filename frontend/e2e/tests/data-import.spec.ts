/**
 * Data integration: Training uploads a provider file, checks the dry-run preview and imports it. Covers the happy
 * path with database state, idempotent re-import, missing headers, an empty (headers only) file and a wrong file type.
 */
import { test, expect, heading } from "../support/test";
import { data, fixtureFile } from "../support/data";
import type { Page } from "@playwright/test";

const { uploads: fx } = data;

async function openWizard(page: Page) {
  await page.goto("/data-sources");
  await expect(heading(page, "Data integration center")).toBeVisible();
  await page.getByRole("button", { name: "Upload CSV or Excel" }).click();
  const dialog = page.getByRole("dialog", { name: "Upload a provider file" });
  await expect(dialog).toBeVisible();
  return dialog;
}

interface Imports { batches: Batch[] }
interface Batch { id: number; provider: string; file_name: string; rows_read: number; rows_inserted: number; rows_duplicate: number }

test.describe("provider file upload", () => {
  test.beforeEach(async ({ signIn }) => {
    await signIn("Training");
  });

  test("preview, import and re-import a valid file", async ({ page, apiAs }) => {
    const v = fx.valid;
    const training = await apiAs("Training");
    const before = (await training.json<Imports>("/api/imports")).batches;

    const dialog = await openWizard(page);
    await dialog.locator("#upload-file").setInputFiles(fixtureFile(v.file));
    await expect(dialog.getByRole("combobox", { name: "Provider format" })).toHaveText(v.provider); // guessed from the file name
    await dialog.getByRole("button", { name: "Run preview" }).click();
    await expect(dialog.getByText("Header check passed")).toBeVisible();
    await expect(dialog.getByText(v.previewMessage)).toBeVisible();

    // Preview is a dry run: nothing was written.
    expect((await training.json<Imports>("/api/imports")).batches).toHaveLength(before.length);

    await dialog.getByRole("button", { name: `Import ${v.wouldInsert} rows` }).click();
    await expect(dialog.getByText("Import finished")).toBeVisible();
    await expect(dialog.getByText(`${v.rows} rows read, ${v.wouldInsert} new, 0 duplicates skipped`)).toBeVisible();

    const after = (await training.json<Imports>("/api/imports")).batches;
    expect(after).toHaveLength(before.length + 1);
    const batch = after.find((b) => !before.some((x) => x.id === b.id))!;
    expect(batch).toMatchObject({ provider: v.provider, file_name: v.file.split("/").pop(), rows_read: v.rows, rows_inserted: v.wouldInsert });
    const audit = await training.json<{ items: { action: string }[] }>("/api/audit?action=import.file");
    expect(audit.items.length).toBeGreaterThan(0);

    await dialog.getByText("Close", { exact: true }).click(); // footer button (the corner X is icon-only)
    // Import history: the new batch is listed with its provider, the importing user and the row counts.
    const historyRow = page.getByRole("table", { name: "Import history" }).getByRole("row").filter({ hasText: data.users.roles.Training.email });
    await expect(historyRow).toContainText(v.provider);
    await expect(historyRow).toContainText(String(v.wouldInsert));

    // Importing the same file again would add nothing.
    const again = await openWizard(page);
    await again.locator("#upload-file").setInputFiles(fixtureFile(v.file));
    await again.getByRole("button", { name: "Run preview" }).click();
    await expect(again.getByText(v.reimportMessage)).toBeVisible();
    await expect(again.getByRole("button", { name: /^Import/ })).toBeDisabled();
  });

  test("a file missing required headers is refused at the header check", async ({ page }) => {
    const m = fx.missingHeaders;
    const dialog = await openWizard(page);
    await dialog.locator("#upload-file").setInputFiles(fixtureFile(m.file));
    await dialog.getByRole("button", { name: "Run preview" }).click();
    await expect(dialog.getByText("Header check failed")).toBeVisible();
    await expect(dialog.getByText(m.previewMessage)).toBeVisible();
    await expect(dialog.getByText(`Missing: ${m.missing.join(", ")}`)).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Import/ })).toBeDisabled();
  });

  test("a file with headers but no rows has nothing to import", async ({ page }) => {
    const e = fx.headersOnly;
    const dialog = await openWizard(page);
    await dialog.locator("#upload-file").setInputFiles(fixtureFile(e.file));
    await dialog.getByRole("button", { name: "Run preview" }).click();
    await expect(dialog.getByText("Header check passed")).toBeVisible();
    await expect(dialog.getByText(e.previewMessage)).toBeVisible();
    await expect(dialog.getByRole("button", { name: /^Import/ })).toBeDisabled();
  });

  test("a file that is not CSV or Excel is rejected in the browser and by the API", async ({ page, apiAs }) => {
    const w = fx.wrongType;
    const dialog = await openWizard(page);
    await dialog.locator("#upload-file").setInputFiles(fixtureFile(w.file));
    await expect(dialog.getByText(w.clientError)).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Run preview" })).toBeDisabled();

    const training = await apiAs("Training");
    const r = await training.raw.post("/api/imports/preview", {
      multipart: { provider: "Supplementary", file: { name: w.file.split("/").pop()!, mimeType: "application/pdf", buffer: Buffer.from("not a csv") } },
    });
    expect(r.status()).toBe(400);
    expect((await r.json()).detail).toContain(w.apiError);
  });
});
