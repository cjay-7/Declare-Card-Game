import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Icon, ICON_NAMES, type IconName } from "../Icon";

describe("Icon", () => {
  it("is hidden from assistive tech when no title is given", () => {
    const { container } = render(<Icon name="eye" />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg!.getAttribute("aria-hidden")).toBe("true");
    expect(svg!.getAttribute("role")).toBeNull();
  });

  it("exposes role img and an accessible name when a title is given", () => {
    render(<Icon name="warning" title="Warning" />);
    const img = screen.getByRole("img", { name: "Warning" });
    expect(img.tagName.toLowerCase()).toBe("svg");
    expect(img.getAttribute("aria-hidden")).toBeNull();
    expect(img.querySelector("title")?.textContent).toBe("Warning");
  });

  it("strokes with currentColor and has no fill colour", () => {
    const { container } = render(<Icon name="check" />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("stroke")).toBe("currentColor");
    expect(svg.getAttribute("fill")).toBe("none");
    const painted = Array.from(svg.querySelectorAll("path, circle, rect"));
    expect(painted.length).toBeGreaterThan(0);
    for (const el of painted) {
      const fill = el.getAttribute("fill");
      expect(fill === null || fill === "none").toBe(true);
      expect(el.getAttribute("stroke")).toBeNull();
    }
  });

  it.each(ICON_NAMES)("renders the %s icon as an svg with at least one shape", (name: IconName) => {
    const { container } = render(<Icon name={name} />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg!.querySelectorAll("path, circle, rect").length).toBeGreaterThan(0);
  });

  it("sets width and height from the size prop", () => {
    const { container } = render(<Icon name="bolt" size={28} />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("width")).toBe("28");
    expect(svg.getAttribute("height")).toBe("28");
  });

  it("defaults to 16px", () => {
    const { container } = render(<Icon name="bolt" />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("width")).toBe("16");
    expect(svg.getAttribute("height")).toBe("16");
  });
});
