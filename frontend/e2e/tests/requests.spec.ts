/**
 * Training requests: an employee requests a course from the catalogue, then Manager, Training and (for paid
 * requests) Finance decide in turn. Covers form validation, the boundary of the justification rule, the full
 * multi-role approval chain with server-side state, rejection rules and empty queues.
 */
import { test, expect, findRow, heading, toast } from "../support/test";
import { data } from "../support/data";
import type { Page } from "@playwright/test";

const { users, requests: fx } = data;

/** Opens the request dialog for the fixture course from the catalogue. */
async function openRequestDialog(page: Page) {
  await page.goto(`/catalogue?course=${fx.course.id}`);
  const sheet = page.getByRole("dialog", { name: fx.course.title });
  await sheet.getByRole("button", { name: "Request training" }).click();
  const dialog = page.getByRole("dialog", { name: "Request training" });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function fillRequest(dialog: ReturnType<Page["getByRole"]>, v: { cost?: string; duration?: string; costCentre?: string; justification?: string }) {
  if (v.cost !== undefined) await dialog.getByLabel("Cost (EUR)").fill(v.cost);
  if (v.duration !== undefined) await dialog.getByLabel("Duration (hours)").fill(v.duration);
  if (v.costCentre !== undefined) await dialog.getByLabel("Cost centre (if known)").fill(v.costCentre);
  if (v.justification !== undefined) await dialog.getByLabel("Business justification").fill(v.justification);
}

/** Opens a request from the approvals table and returns the detail sheet. */
async function openRequest(page: Page, requestId: string) {
  await (await findRow(page, requestId)).click();
  const sheet = page.getByRole("dialog").filter({ hasText: requestId });
  await expect(sheet).toBeVisible();
  return sheet;
}

test.describe("request form validation", () => {
  for (const bad of fx.invalid) {
    test(`refuses a request with ${bad.name}`, { tag: "@mobile" }, async ({ page, signIn, apiAs }) => {
      await signIn("Employee");
      let posted = false;
      page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/api/requests")) posted = true; });

      const dialog = await openRequestDialog(page);
      await fillRequest(dialog, bad);
      await dialog.getByRole("button", { name: "Submit request" }).click();
      await expect(dialog.getByText(bad.error)).toBeVisible();
      await expect(dialog).toBeVisible();

      expect(posted).toBe(false);
      const employee = await apiAs("Employee");
      const mine = await employee.json<{ course_id: string }[]>("/api/requests");
      expect(mine.filter((r) => r.course_id === fx.course.id)).toHaveLength(0);
    });
  }

  test("the API refuses a negative cost even if the form is bypassed", async ({ apiAs }) => {
    const employee = await apiAs("Employee");
    const r = await employee.post("/api/requests", { course_id: fx.course.id, cost_eur: -1, justification: fx.paid.justification });
    expect(r.status()).toBe(422);
  });
});

test.describe("approval chain", () => {
  test("a free request with the shortest accepted justification goes Manager -> Training only", async ({ page, signIn, apiAs }) => {
    await signIn("Employee");
    const dialog = await openRequestDialog(page);
    await fillRequest(dialog, { cost: fx.free.cost, justification: fx.boundary.justificationMinLength });
    await dialog.getByRole("button", { name: "Submit request" }).click();
    await expect(toast(page, /Request R\d+ submitted\. Approval path: Manager, then Training\.$/)).toBeVisible();

    const employee = await apiAs("Employee");
    const [req] = (await employee.json<any[]>("/api/requests")).filter((r) => r.course_id === fx.course.id);
    expect(req).toMatchObject({ state: "Pending", current_stage: "Manager", stages: ["Manager", "Training"], paid: false, justification: fx.boundary.justificationMinLength });
  });

  test("a paid request is approved by Manager, Training and Finance and becomes an assignment", async ({ page, signIn, apiAs }) => {
    test.slow(); // four sessions, three decisions
    const employeeWho = users.roles.Employee;

    // 1. Employee submits from the catalogue.
    await signIn("Employee");
    const dialog = await openRequestDialog(page);
    await fillRequest(dialog, fx.paid);
    await dialog.getByRole("button", { name: "Submit request" }).click();
    const submitted = toast(page, /Request R\d+ submitted\. Approval path: Manager, then Training, then Finance\./);
    await expect(submitted).toBeVisible();
    const requestId = (await submitted.innerText()).match(/R\d+/)![0];

    await page.goto("/requests");
    await expect(heading(page, "Training requests")).toBeVisible();
    await expect(await findRow(page, requestId)).toContainText("Pending, Manager");

    // 2. Manager approves from "Awaiting me".
    await signIn("Manager");
    await page.goto("/requests");
    await expect(heading(page, "Approvals")).toBeVisible();
    let sheet = await openRequest(page, requestId);
    await expect(sheet).toContainText(employeeWho.name);
    await expect(sheet).toContainText(fx.paid.justification);
    await expect(sheet).toContainText("paid: Finance stage applies");
    await sheet.getByLabel(/Comment/).fill(fx.approvalComment);
    await sheet.getByRole("button", { name: "Approve" }).click();
    await expect(toast(page, `${requestId} approved. Now waiting for Training.`)).toBeVisible();

    // Finance cannot jump the queue while Training has not decided.
    const finance = await apiAs("Finance");
    expect((await finance.post(`/api/requests/${requestId}/decision`, { decision: "Approved" })).status()).toBe(403);

    // 3. Training approves.
    await signIn("Training");
    await page.goto("/requests");
    sheet = await openRequest(page, requestId);
    await expect(sheet).toContainText(fx.approvalComment); // the manager's comment is on the timeline
    await sheet.getByRole("button", { name: "Approve" }).click();
    await expect(toast(page, `${requestId} approved. Now waiting for Finance.`)).toBeVisible();

    // 4. Finance gives the final approval.
    await signIn("Finance");
    await page.goto("/requests");
    await expect(heading(page, "Paid approvals")).toBeVisible();
    sheet = await openRequest(page, requestId);
    await sheet.getByRole("button", { name: "Approve" }).click();
    await expect(toast(page, `${requestId} approved. Final state: Approved.`)).toBeVisible();

    // Server state: approved, three audited decisions, an assignment for the employee, and the employee is told.
    const employee = await apiAs("Employee");
    const req = (await employee.json<any[]>("/api/requests")).find((r) => r.request_id === requestId);
    expect(req.state).toBe("Approved");
    expect(req.decisions.map((d: any) => [d.role, d.decision])).toEqual([["Manager", "Approved"], ["Training", "Approved"], ["Finance", "Approved"]]);
    const profile = await employee.json<any>(`/api/people/${employeeWho.personId}`);
    expect(profile.assignments.some((a: any) => a.type === "Approved Request" && a.course_id === fx.course.id)).toBe(true);
    const notes = await employee.json<{ items: { title: string; body: string | null }[] }>("/api/notifications");
    expect(notes.items.map((n) => n.title)).toContain(`Request approved: ${fx.course.title}`);

    // The employee sees the final state too.
    await signIn("Employee");
    await page.goto("/requests");
    await expect(await findRow(page, requestId)).toContainText("Approved");
    await page.goto("/notifications");
    await expect(page.getByText(`Request approved: ${fx.course.title}`).first()).toBeVisible();
  });

  test("a rejection needs a comment, ends the request and blocks later stages", async ({ page, signIn, apiAs }) => {
    const employee = await apiAs("Employee");
    const created = await employee.post("/api/requests", { course_id: fx.course.id, cost_eur: Number(fx.paid.cost), justification: fx.paid.justification });
    expect(created.ok()).toBeTruthy();
    const { request_id: requestId } = await created.json();

    await signIn("Manager");
    await page.goto("/requests");
    const sheet = await openRequest(page, requestId);
    await sheet.getByLabel(/Comment/).fill(fx.rejection.tooShortComment);
    await sheet.getByRole("button", { name: "Reject" }).click();
    await expect(sheet.getByText("Explain the rejection in a comment (at least 5 characters).")).toBeVisible();

    await sheet.getByLabel(/Comment/).fill(fx.rejection.comment);
    await sheet.getByRole("button", { name: "Reject" }).click();
    await expect(toast(page, `${requestId} rejected. Final state: Rejected.`)).toBeVisible();

    await page.getByRole("radio", { name: /Rejected/ }).click();
    await findRow(page, requestId);

    const req = (await employee.json<any[]>("/api/requests")).find((r) => r.request_id === requestId);
    expect(req).toMatchObject({ state: "Rejected" });
    expect(req.decisions[0]).toMatchObject({ role: "Manager", decision: "Rejected", comment: fx.rejection.comment });
    const training = await apiAs("Training");
    expect([403, 409]).toContain((await training.post(`/api/requests/${requestId}/decision`, { decision: "Approved" })).status());
  });
});

test.describe("empty queues and first run", () => {
  test("Finance has nothing awaiting a decision in the baseline", async ({ page, signIn }) => {
    await signIn("Finance");
    await page.goto("/requests");
    await expect(heading(page, "Paid approvals")).toBeVisible();
    await expect(page.getByText("Nothing is waiting for your decision.")).toBeVisible();
  });

  test("an employee with no history sees empty requests and notifications", { tag: "@mobile" }, async ({ page, signIn }) => {
    await signIn("Employee", users.firstRunEmployee.email);
    await page.goto("/requests");
    await expect(heading(page, "Training requests")).toBeVisible();
    await expect(page.getByText("No requests in this view.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Request from the catalogue" })).toBeVisible();

    await page.goto("/notifications");
    await expect(page.getByText("No notifications yet")).toBeVisible();
  });
});
