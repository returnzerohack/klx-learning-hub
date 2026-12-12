import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SplitRow } from "./split-row";

describe("SplitRow", () => {
  it("hides and shows the side panel, remembering the choice", async () => {
    const { unmount } = render(<SplitRow id="t" label="AI insights" main={<p>main</p>} aside={<p>insights</p>} />);
    const hide = screen.getByRole("button", { name: "Hide AI insights" });
    expect(hide.className).toContain("opacity-60");
    await userEvent.click(hide);
    // on wide screens the panel folds into a rail; on small screens it stays stacked (always shown)
    expect(screen.queryByRole("button", { name: "Hide AI insights" })).toBeNull();
    expect(screen.getByRole("button", { name: "Show AI insights" })).toHaveAttribute("aria-expanded", "false");
    expect(localStorage.getItem("klx.panel.t")).toBe("false");
    unmount();
    render(<SplitRow id="t" label="AI insights" main={<p>main</p>} aside={<p>insights</p>} />);
    await userEvent.click(screen.getByRole("button", { name: "Show AI insights" }));
    expect(screen.getByRole("button", { name: "Hide AI insights" })).toBeInTheDocument();
    expect(localStorage.getItem("klx.panel.t")).toBe("true");
  });
});
