/**
 * IFCAM directory: Training runs the synchronisation, sees the run summary and downloads the 28-column directory.
 * The run writes CSV files under the E2E state directory (KLX_OUTPUTS_DIR), never into the repository's outputs/.
 */
import fs from "node:fs";
import { test, expect, heading, toast } from "../support/test";

interface Run { id: number; stats: { exported_rows: number; added: number; removed: number } }

test("a synchronisation run is reproducible and its directory CSV has the 28 IFCAM columns", async ({ page, signIn, apiAs }) => {
  const training = await apiAs("Training");
  const runsBefore = await training.json<Run[]>("/api/ifcam/runs");
  const baseline = runsBefore[0];

  await signIn("Training");
  await page.goto("/ifcam");
  await expect(heading(page, "IFCAM intelligence center")).toBeVisible();
  await expect(page.getByText("Rows exported")).toBeVisible();

  await page.getByRole("button", { name: "Run synchronisation" }).click();
  await expect(toast(page, /Run \d+ finished\. Output identical to the previous run\./)).toBeVisible();

  const runsAfter = await training.json<Run[]>("/api/ifcam/runs");
  expect(runsAfter).toHaveLength(runsBefore.length + 1);
  expect(runsAfter[0].stats).toMatchObject({ exported_rows: baseline.stats.exported_rows, added: baseline.stats.added, removed: baseline.stats.removed });
  await expect(page.getByText(`From run ${runsAfter[0].id} results`)).toBeVisible();

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Directory CSV (28 columns)" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^IFCAM_Directory_\d{8}\.csv$/);
  const csv = fs.readFileSync(await download.path(), "utf-8").replace(/^\uFEFF/, "");
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  expect(header.split(";")).toHaveLength(28); // IFCAM import format is semicolon-separated
  expect(rows).toHaveLength(runsAfter[0].stats.exported_rows);
});

test("only Training can run the synchronisation", async ({ apiAs }) => {
  for (const role of ["Employee", "Manager", "Finance"] as const) {
    const client = await apiAs(role);
    expect((await client.post("/api/ifcam/sync")).status(), role).toBe(403);
  }
});
