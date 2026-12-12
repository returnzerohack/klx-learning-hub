import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { bodyOf, mockFetch } from "@/test/fetch";

const replace = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: replace }),
  useSearchParams: () => search,
}));

import LoginPage from "./page";

const USER = { email: "pedro@example.invalid", role: "Training", person_id: "P30", name: "Pedro Almeida" };
const config = (demo: boolean) => ({ demo_login: demo, password_min: 12, session_hours: 12, idle_minutes: 120 });

beforeEach(() => {
  replace.mockReset();
  search = new URLSearchParams();
});

async function fill(email: string, pw: string) {
  await userEvent.type(await screen.findByLabelText("Work email"), email);
  await userEvent.type(screen.getByLabelText("Password"), pw);
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("sign-in page", () => {
  it("asks which role to use, then signs in and goes to the requested page", async () => {
    search = new URLSearchParams({ next: "/compliance" });
    const f = mockFetch((url, init) => {
      if (url === "/api/auth/config") return { body: config(false) };
      if (url === "/api/auth/login") {
        const b = bodyOf(init);
        return b.role
          ? { body: { user: { ...USER, role: b.role }, expires_at: "2026-12-13T00:00:00Z", session_id: "s1" } }
          : { body: { status: "choose_role", name: "Pedro Almeida", roles: [{ role: "Training", scope: "Whole company" }, { role: "Finance", scope: "Paid approvals only" }] } };
      }
    });
    render(<LoginPage />);
    await fill("pedro@example.invalid", "violet harbour trumpet");
    expect(await screen.findByText("Welcome back, Pedro")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Training/ })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("radio", { name: /Finance/ }));
    await userEvent.click(screen.getByRole("button", { name: /Continue as Finance/ }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/compliance"));
    const last = bodyOf(f.mock.calls.at(-1)![1] as RequestInit);
    expect(last).toMatchObject({ email: "pedro@example.invalid", role: "Finance" });
    expect(JSON.parse(localStorage.getItem("klx.user")!).role).toBe("Finance");
  });

  it("shows the server's message on a wrong password and stays on the page", async () => {
    mockFetch((url) => {
      if (url === "/api/auth/config") return { body: config(false) };
      if (url === "/api/auth/login") return { status: 401, body: { detail: "Wrong email or password." } };
    });
    render(<LoginPage />);
    await fill("pedro@example.invalid", "nope");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong email or password.");
    expect(replace).not.toHaveBeenCalled();
  });

  it("validates empty fields without calling the server", async () => {
    const f = mockFetch((url) => (url === "/api/auth/config" ? { body: config(false) } : undefined));
    render(<LoginPage />);
    await userEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter your work email.");
    expect(f.mock.calls.filter(([u]) => String(u) === "/api/auth/login")).toHaveLength(0);
  });

  it("offers demo roles only when the server allows them", async () => {
    mockFetch((url) => (url === "/api/auth/config" ? { body: config(false) } : undefined));
    const { unmount } = render(<LoginPage />);
    await screen.findByLabelText("Work email");
    expect(screen.queryByText(/explore with demo data/)).toBeNull();
    unmount();
    mockFetch((url) => {
      if (url === "/api/auth/config") return { body: config(true) };
      if (url === "/api/auth/demo-sessions") return { body: [{ role: "Manager", email: "m@x", name: "Adriana Ramos" }] };
    });
    render(<LoginPage />);
    expect(await screen.findByText(/explore with demo data/)).toBeInTheDocument();
    expect(await screen.findByText("Adriana Ramos")).toBeInTheDocument();
  });

  it("explains why the person is back on the sign-in page", async () => {
    search = new URLSearchParams({ reason: "expired" });
    mockFetch((url) => (url === "/api/auth/config" ? { body: config(false) } : undefined));
    render(<LoginPage />);
    expect(await screen.findByText(/Your session ended/)).toBeInTheDocument();
  });
});
