import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect } from "vitest";
import { Wordmark } from "../Wordmark";

describe("Wordmark", () => {
  it("renders the text DECLARE", () => {
    render(<Wordmark />);
    expect(screen.getByText("DECLARE")).toBeInTheDocument();
  });

  it("renders a decorative mark with empty alt", () => {
    const { container } = render(<Wordmark />);
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute("alt", "");
    expect(img).toHaveAttribute("src", "/logo-mark.svg");
  });

  it("omits the mark when showMark is false", () => {
    const { container } = render(<Wordmark showMark={false} />);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("DECLARE")).toBeInTheDocument();
  });

  it.each(["sm", "md", "lg"] as const)("renders size %s", (size) => {
    const { container } = render(<Wordmark size={size} />);
    expect(screen.getByText("DECLARE")).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute("data-size", size);
  });

  it("scales the hard shadow offset with size", () => {
    const shadows = (["sm", "md", "lg"] as const).map((size) => {
      const { unmount } = render(<Wordmark size={size} />);
      const s = screen.getByText("DECLARE").style.textShadow;
      unmount();
      return s;
    });
    expect(shadows[0]).toContain("2px");
    expect(shadows[1]).toContain("4px");
    expect(shadows[2]).toContain("6px");
  });

  it("uses tokens only, no raw hex colours", () => {
    const { container } = render(<Wordmark />);
    const el = screen.getByText("DECLARE");
    expect(el.getAttribute("style")).toContain("var(--");
    expect(el.style.color).toContain("var(--primary)");
    expect(el.style.textShadow).toContain("var(--declare)");
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("passes className through", () => {
    const { container } = render(<Wordmark className="extra" />);
    expect(container.firstElementChild).toHaveClass("extra");
  });
});
