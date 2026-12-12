/**
 * Catalogue: search and empty results, voluntary enrolment (no approval needed), and course administration by
 * Training with validation and persistence.
 */
import { test, expect, heading, toast } from "../support/test";
import { data } from "../support/data";

const { users, catalogue: fx } = data;

test.describe("browse and search", () => {
  test("search narrows the catalogue and an unknown term shows the empty state", { tag: "@mobile" }, async ({ page, signIn }) => {
    await signIn("Employee");
    await page.goto("/catalogue");
    await expect(heading(page, "Training catalogue")).toBeVisible();
    await expect(page.getByText(`${fx.activeCourseCount} courses`)).toBeVisible();

    const search = page.getByRole("textbox", { name: "Search courses" });
    await search.fill(fx.search.match.term);
    await expect(page.getByRole("button", { name: fx.search.match.expectTitle })).toBeVisible();
    await expect(page.getByText(`${fx.activeCourseCount} courses`)).toBeHidden();

    await search.fill(fx.search.noMatch);
    await expect(page.getByText("No course matches")).toBeVisible();
    await expect(page.getByText("0 courses")).toBeVisible();

    await search.fill("");
    await expect(page.getByText(`${fx.activeCourseCount} courses`)).toBeVisible();
  });

  test("course details open from a shareable link", async ({ page, signIn }) => {
    await signIn("Employee");
    await page.goto(`/catalogue?course=${fx.freeCourseToEnrol.id}`);
    const sheet = page.getByRole("dialog", { name: fx.freeCourseToEnrol.title });
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText(fx.freeCourseToEnrol.id);
    await expect(sheet).toContainText("Free");
  });
});

test.describe("voluntary enrolment", () => {
  test("an employee adds a free course to their plan without creating a request", async ({ page, signIn, apiAs }) => {
    const who = users.roles.Employee;
    const employee = await apiAs("Employee");
    const requestsBefore = (await employee.json<unknown[]>("/api/requests")).length;

    await signIn("Employee");
    await page.goto(`/catalogue?course=${fx.freeCourseToEnrol.id}`);
    await page.getByRole("dialog", { name: fx.freeCourseToEnrol.title }).getByRole("button", { name: "Add to plan" }).click();
    await expect(toast(page, `Added ${fx.freeCourseToEnrol.title} to your learning plan.`)).toBeVisible();

    const profile = await employee.json<any>(`/api/people/${who.personId}`);
    expect(profile.assignments.some((a: any) => a.course_id === fx.freeCourseToEnrol.id)).toBe(true);
    expect((await employee.json<unknown[]>("/api/requests")).length).toBe(requestsBefore);
  });
});

test.describe("course administration", () => {
  test("only Training sees the course editor", async ({ page, signIn }) => {
    await signIn("Employee");
    await page.goto("/catalogue");
    await expect(heading(page, "Training catalogue")).toBeVisible();
    await expect(page.getByRole("button", { name: "New course" })).toHaveCount(0);
  });

  test("Training is told what is wrong, then creates a course that is searchable and audited", async ({ page, signIn, apiAs }) => {
    await signIn("Training");
    await page.goto("/catalogue");
    await page.getByRole("button", { name: "New course" }).click();
    const dialog = page.getByRole("dialog", { name: "New catalogue course" });

    await dialog.getByLabel("Title").fill(fx.invalidCourse.title);
    await dialog.getByLabel("External URL").fill(fx.invalidCourse.externalUrl);
    await dialog.getByRole("button", { name: "Save course" }).click();
    for (const message of fx.invalidCourse.errors) await expect(dialog.getByText(message)).toBeVisible();

    const c = fx.newCourse;
    await dialog.getByLabel("Title").fill(c.title);
    await dialog.getByLabel("Provider").fill(c.provider);
    await dialog.getByLabel("Category").fill(c.category);
    await dialog.getByLabel("External URL").fill(c.externalUrl);
    await dialog.getByLabel("Duration (hours)").fill(c.duration);
    await dialog.getByLabel("Cost (EUR)").fill(c.cost);
    await dialog.getByLabel("Description").fill(c.description);
    await dialog.getByRole("button", { name: "Save course" }).click();
    const saved = toast(page, /C\d+ saved and audited\./);
    await expect(saved).toBeVisible();
    const courseId = (await saved.innerText()).match(/C\d+/)![0];
    await expect(dialog).toBeHidden();

    await page.getByRole("textbox", { name: "Search courses" }).fill(c.title);
    await expect(page.getByRole("button", { name: c.title })).toBeVisible();

    const training = await apiAs("Training");
    expect(await training.json(`/api/courses/${courseId}`)).toMatchObject({ title: c.title, provider: c.provider, active: true, duration_hours: Number(c.duration) });
    const audit = await training.json<{ items: { action: string; entity_id: string }[] }>(`/api/audit?action=catalogue.created&entity_id=${courseId}`);
    expect(audit.items).toHaveLength(1);

    // The new course is visible to employees right away.
    const employee = await apiAs("Employee");
    const found = await employee.json<{ items: { course_id: string }[] }>(`/api/catalogue?q=${encodeURIComponent(c.title)}`);
    expect(found.items.map((x) => x.course_id)).toContain(courseId);
  });
});
