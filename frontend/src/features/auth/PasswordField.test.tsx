import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PasswordField } from "./PasswordField";
import { PasswordRules } from "./PasswordRules";

describe("PasswordField", () => {
  it("toggles visibility with an accessible button", async () => {
    render(<><label htmlFor="p">Password</label><PasswordField id="p" defaultValue="secret" /></>);
    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("type", "password");
    await userEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(input).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "Hide password" })).toHaveAttribute("aria-pressed", "true");
  });

  it("warns when Caps Lock is on", () => {
    render(<><label htmlFor="p">Password</label><PasswordField id="p" /></>);
    fireEvent.keyDown(screen.getByLabelText("Password"), { key: "A", modifierCapsLock: true } as KeyboardEventInit);
    expect(screen.getByText("Caps Lock is on")).toBeInTheDocument();
  });
});

describe("PasswordRules", () => {
  it("announces met and unmet rules", () => {
    render(<PasswordRules password="violet harbour" email="ana@example.invalid" />);
    expect(screen.getByText(/At least 12 characters/).textContent).toContain("(met)");
    render(<PasswordRules password="ana-ana-ana-ana" email="anabela@example.invalid" />);
    expect(screen.getAllByText(/Doesn't contain your name/)[1].textContent).toContain("(met)");
  });
});
