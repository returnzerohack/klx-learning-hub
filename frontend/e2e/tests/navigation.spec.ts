/**
 * Role-aware navigation and access: each role sees its own menu, cannot open another role's pages (UI notice and
 * API 403), managers only reach their direct reports, and the phone layout keeps navigation in a drawer.
 */
import { test, expect, heading } from "../support/test";
import { data, ROLES, type Role } from "../support/data";

const { users } = data;
const nav = users.navigation as unknown as Record<Role, { visible: string[]; hidden: string[] }>;
const forbidden = Object.entries(users.forbiddenPages).filter(([k]) => !k.startsWith("$")) as [Role, { page: string; api: string }][];

test.describe("menus per role", () => {
  for (const role of ROLES) {
    test(`${role} sees only their sections`, async ({ page, signIn }) => {
      const who = users.roles[role];
      await signIn(role);
      await page.goto(who.home);
      await expect(heading(page, role === "Employee" ? `Hello, ${who.name.split(" ")[0]}` : who.homeHeading)).toBeVisible();
      await expect(page.getByRole("button", { name: `Account: ${who.name}, ${role} session` })).toBeVisible();

      const sections = page.getByRole("navigation", { name: "Sections" });
      for (const label of nav[role].visible) await expect(sections.getByRole("link", { name: label, exact: true })).toBeAttached();
      for (const label of nav[role].hidden) await expect(sections.getByRole("link", { name: label, exact: true })).toHaveCount(0);
    });
  }

  test("following a menu link opens the page and marks it current", async ({ page, signIn }) => {
    await signIn("Training");
    await page.goto("/dashboard");
    const sections = page.getByRole("navigation", { name: "Sections" });
    await sections.getByRole("link", { name: "IFCAM center", exact: true }).click();
    await expect(page).toHaveURL(/\/ifcam$/);
    await expect(heading(page, "IFCAM intelligence center")).toBeVisible();
    await expect(sections.getByRole("link", { name: "IFCAM center", exact: true })).toHaveAttribute("aria-current", "page");
  });
});

test.describe("access outside the role", () => {
  for (const [role, target] of forbidden) {
    test(`${role} cannot open ${target.page}`, async ({ page, signIn, apiAs }) => {
      await signIn(role);
      await page.goto(target.page);
      await expect(page.getByText("This page is not part of your role")).toBeVisible();
      await page.getByRole("button", { name: "Go to your start page" }).click();
      await expect(page).toHaveURL(new RegExp(`${users.roles[role].home}$`));

      const client = await apiAs(role);
      expect((await client.get(target.api)).status()).toBe(403);
    });
  }

  test("a manager opens a direct report but not someone outside the team", async ({ page, signIn, apiAs }) => {
    const employee = users.roles.Employee;
    await signIn("Manager");

    await page.goto(`/people/${employee.personId}`);
    await expect(page.getByText(employee.name).first()).toBeVisible();

    await page.goto(`/people/${users.nonReportOfManager.personId}`);
    await expect(page.getByText("Your role cannot see this")).toBeVisible();
    await expect(page.getByText("not authorized for this employee")).toBeVisible();

    const manager = await apiAs("Manager");
    expect((await manager.get(`/api/people/${users.nonReportOfManager.personId}`)).status()).toBe(403);
  });
});

test.describe("team list", () => {
  test("a manager's team list holds exactly their direct reports and drills into a profile", async ({ page, signIn, apiAs }) => {
    const mgr = users.roles.Manager;
    await signIn("Manager");
    await page.goto("/people");
    await expect(heading(page, "My team")).toBeVisible();
    await expect(page.getByText(`of ${mgr.teamSize}`)).toBeVisible(); // pager: "1–25 of 56"

    const manager = await apiAs("Manager");
    expect((await manager.json<{ team_size: number }>("/api/dashboard/team")).team_size).toBe(mgr.teamSize);

    const search = page.getByRole("textbox", { name: "Search employees" });
    await search.fill(users.roles.Employee.name);
    const row = page.getByRole("row").filter({ hasText: users.roles.Employee.name });
    await expect(row).toBeVisible();
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/people/${users.roles.Employee.personId}$`));

    await page.goto("/people");
    await page.getByRole("textbox", { name: "Search employees" }).fill(users.nonReportOfManager.name);
    await expect(page.getByText("Nothing to show for these filters.")).toBeVisible();
  });

  test("the API caps page size at 2,000 rows", async ({ apiAs }) => {
    const training = await apiAs("Training");
    expect((await training.get("/api/compliance/employees?limit=2000")).status()).toBe(200);
    expect((await training.get("/api/compliance/employees?limit=2001")).status()).toBe(422);
  });
});

test.describe("phone layout", () => {
  test("navigation lives in a drawer that closes after choosing a page", { tag: "@mobile-only" }, async ({ page, signIn }) => {
    await signIn("Employee");
    await page.goto("/dashboard");
    await expect(page.getByRole("navigation", { name: "Sections" })).toBeHidden();

    await page.getByRole("button", { name: "Open navigation" }).click();
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    await expect(drawer).toBeVisible();
    await drawer.getByRole("link", { name: "Catalogue", exact: true }).click();
    await expect(page).toHaveURL(/\/catalogue$/);
    await expect(drawer).toBeHidden();
    await expect(heading(page, "Training catalogue")).toBeVisible();
  });

  test("tables and dialogs fit the screen without horizontal page scroll", { tag: "@mobile-only" }, async ({ page, signIn }) => {
    await signIn("Employee");
    for (const path of ["/dashboard", "/catalogue", "/requests"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
    }
  });
});
