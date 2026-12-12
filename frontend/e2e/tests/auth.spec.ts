/**
 * Sign-in journeys: route protection, demo sessions per role, form validation, password setup through a one-time
 * link, multi-role choice, lockout boundary and sign-out.
 */
import { test, expect, formAlert, heading, switchToClassic } from "../support/test";
import { data, ROLES } from "../support/data";

const { users, passwords } = data;

test.describe("route protection", () => {
  test("a signed-out visitor is sent to sign in and returns to the deep link afterwards", { tag: "@mobile" }, async ({ page }) => {
    await page.goto("/catalogue");
    await expect(page).toHaveURL(/\/login\?next=%2Fcatalogue$/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    await page.getByRole("button", { name: /^Employee/ }).click();
    await expect(page).toHaveURL(/\/catalogue$/);
    await switchToClassic(page);
    await expect(heading(page, "Training catalogue")).toBeVisible();
  });

  test("the API refuses calls without a session", async ({ request }) => {
    const r = await request.get(`/api/people/${users.roles.Employee.personId}`);
    expect(r.status()).toBe(401);
  });
});

test.describe("demo sign-in", () => {
  test.use({ uiMode: null }); // keep the app's own first-run layout

  for (const role of ROLES) {
    test(`${role} lands on their start page with a ${role} session`, async ({ page }) => {
      const who = users.roles[role];
      await page.goto("/login");
      await page.getByRole("button", { name: new RegExp(`^${role}`) }).click();
      await expect(page).toHaveURL(new RegExp(`${who.home}$`));

      const me = await (await page.request.get("/api/auth/me")).json();
      expect(me).toMatchObject({ role, email: who.email, name: who.name, demo: true });
    });
  }

  test("a first sign-in opens the companion; switching to Classic shows the page and survives a reload", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /^Manager/ }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // The classic page exists but is hidden behind the companion until the user switches.
    await expect(heading(page, users.roles.Manager.homeHeading)).toBeHidden();
    await switchToClassic(page);
    await expect(heading(page, users.roles.Manager.homeHeading)).toBeVisible();

    await page.reload();
    await expect(heading(page, users.roles.Manager.homeHeading)).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("klx.ui.mode"))).toBe("classic");
  });

  test("demo as someone else starts a session for that person (first-run employee)", async ({ page }) => {
    const first = users.firstRunEmployee;
    await page.goto("/login");
    await page.getByText("Demo as someone else").click();
    await page.getByLabel("Email for the demo session").fill(first.email);
    await page.getByRole("button", { name: /^Employee/ }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    const me = await (await page.request.get("/api/auth/me")).json();
    expect(me).toMatchObject({ role: "Employee", email: first.email, person_id: first.personId });
  });
});

test.describe("sign-in form validation", () => {
  test("empty fields are explained before anything is sent", { tag: "@mobile" }, async ({ page }) => {
    let loginCalls = 0;
    page.on("request", (r) => { if (r.url().endsWith("/api/auth/login")) loginCalls++; });
    await page.goto("/login");

    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(formAlert(page)).toContainText("Enter your work email.");
    await expect(page.getByLabel("Work email")).toHaveAttribute("aria-invalid", "true");

    await page.getByLabel("Work email").fill(users.unknownEmail);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(formAlert(page)).toContainText("Enter your password.");
    expect(loginCalls).toBe(0);
  });

  test("a malformed email is rejected by the server", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Work email").fill("not-an-email");
    await page.getByLabel("Password", { exact: true }).fill(passwords.wrong);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(formAlert(page)).toContainText("Enter the email address you use at work.");
  });

  test("an unknown account gets the same generic message as a wrong password", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Work email").fill(users.unknownEmail);
    await page.getByLabel("Password", { exact: true }).fill(passwords.wrong);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(formAlert(page)).toContainText("Wrong email or password.");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("password accounts", () => {
  test.use({ uiMode: null });

  test("setup link -> create password -> sign in -> choose role", async ({ page, apiAs }) => {
    const acct = users.multiRoleAccount;
    const training = await apiAs("Training");
    const link = await (await training.post("/api/auth/setup-links", { email: acct.email })).json();
    expect(link.roles).toEqual(acct.roles);

    await page.goto(`/setup-password?token=${link.token}`);
    await expect(page.getByRole("heading", { name: "Create your password" })).toBeVisible();
    await expect(page.getByText(`Hi ${acct.firstName}`)).toBeVisible();

    const save = page.getByRole("button", { name: "Save password" });
    const newPw = page.getByLabel("New password");
    const again = page.getByLabel("Repeat the password");

    // Boundary: one character short of the minimum keeps the button disabled; exactly the minimum is accepted.
    await newPw.fill(passwords.tooShortByOne);
    await expect(page.getByText("At least 12 characters (not met)")).toBeAttached();
    await newPw.fill(passwords.validAtMinimumLength);
    await expect(page.getByText("At least 12 characters (met)")).toBeAttached();

    // Personal data in the password is flagged; a mismatch is shown and blocks saving.
    await newPw.fill(passwords.containsName);
    await expect(page.getByText("Doesn't contain your name or email (not met)")).toBeAttached();
    await expect(save).toBeDisabled();
    await newPw.fill(passwords.valid);
    await again.fill(passwords.wrong);
    await expect(page.getByText("Doesn't match yet.")).toBeVisible();
    await expect(save).toBeDisabled();

    await again.fill(passwords.valid);
    await save.click();
    await expect(page.getByRole("heading", { name: "Password saved" })).toBeVisible();

    await page.getByRole("link", { name: /Continue to sign in/ }).click();
    await expect(page.getByLabel("Work email")).toHaveValue(acct.email);
    await page.getByLabel("Password", { exact: true }).fill(passwords.valid);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();

    // Two roles: the person chooses, Training is preselected.
    await expect(page.getByRole("heading", { name: `Welcome back, ${acct.firstName}` })).toBeVisible();
    const roles = page.getByRole("radiogroup", { name: "Role for this session" });
    await expect(roles.getByRole("radio", { name: /Training/ })).toHaveAttribute("aria-checked", "true");
    await roles.getByRole("radio", { name: /Finance/ }).click();
    await page.getByRole("button", { name: /Continue as Finance/ }).click();
    await expect(page).toHaveURL(/\/requests$/);

    const me = await (await page.request.get("/api/auth/me")).json();
    expect(me).toMatchObject({ role: "Finance", demo: false, has_password: true });
    // Setting the password signed out every older session of that person, including the admin session that sent the link.
    expect((await training.get("/api/auth/accounts")).status()).toBe(401);
    const admin = await apiAs("Training");
    const accounts = await admin.json<{ email: string }[]>("/api/auth/accounts");
    expect(accounts.map((a) => a.email)).toContain(acct.email);

    // The link works once.
    await page.goto(`/setup-password?token=${link.token}`);
    await expect(page.getByRole("heading", { name: "This link can't be used" })).toBeVisible();
  });

  test("an invalid or missing setup link explains what to do", { tag: "@mobile" }, async ({ page }) => {
    await page.goto("/setup-password?token=not-a-real-token");
    await expect(page.getByRole("heading", { name: "This link can't be used" })).toBeVisible();
    await expect(page.getByText("This link is invalid or has expired.")).toBeVisible();
    await page.goto("/setup-password");
    await expect(page.getByText("This page needs the link your Training administrator sent you.")).toBeVisible();
  });

  test("the fifth wrong password locks the account, even against the right password", async ({ page, apiAs }) => {
    const acct = users.multiRoleAccount;
    const training = await apiAs("Training");
    const { token } = await (await training.post("/api/auth/setup-links", { email: acct.email })).json();
    expect((await page.request.post("/api/auth/setup", { data: { token, password: passwords.valid }, headers: { "X-KLX-CSRF": "1" } })).status()).toBe(200);

    await page.goto(`/login?email=${encodeURIComponent(acct.email)}`);
    const pw = page.getByLabel("Password", { exact: true });
    for (let attempt = 1; attempt <= 5; attempt++) {
      await pw.fill(`${passwords.wrong}-${attempt}`);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(formAlert(page)).toContainText("Wrong email or password.");
    }
    await pw.fill(passwords.valid);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(formAlert(page)).toContainText("Too many failed attempts.");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("sign-out", () => {
  test("sign out ends the server session, forgets the cached profile and says so", { tag: "@mobile" }, async ({ page, signIn }) => {
    const who = users.roles.Employee;
    await signIn("Employee");
    await page.goto("/dashboard");
    await expect(heading(page, `Hello, ${who.name.split(" ")[0]}`)).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("klx.user"))).toContain(who.email);

    await page.getByRole("button", { name: `Account: ${who.name}, Employee session` }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login\?reason=signed-out$/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByText("You're signed out.")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("klx.user"))).toBeNull();

    // The session is ended on the server, not just forgotten by the browser.
    expect((await page.request.get("/api/auth/me")).status()).toBe(401);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});
