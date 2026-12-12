import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Markdown } from "./Markdown";

describe("Markdown (assistant answers)", () => {
  it("renders HTML in answers as text, never as markup", () => {
    const { container } = render(<Markdown text={'<img src=x onerror="alert(1)"> **bold** <script>alert(2)</script>'} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("strong")?.textContent).toBe("bold");
    expect(container.textContent).toContain("<img src=x");
  });

  it("only links http(s) URLs, opening them safely", () => {
    const { container } = render(<Markdown text={"See https://hub.example.com/people and javascript:alert(1)"} />);
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("https://hub.example.com/people");
    expect(links[0].getAttribute("rel")).toContain("noreferrer");
  });

  it("builds lists and notices", () => {
    const { container } = render(<Markdown text={"Intro\n- one\n- two\n> careful"} />);
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("blockquote")?.textContent).toBe("careful");
  });
});
