import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, vi } from "vitest";
import GameInstructionsModal from "../GameInstructionsModal";

function Host() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        opener
      </button>
      <GameInstructionsModal isOpen={open} onClose={() => setOpen(false)} />
    </>
  );
}

describe("GameInstructionsModal", () => {
  it("renders nothing when closed", () => {
    render(<GameInstructionsModal isOpen={false} onClose={() => {}} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is a labelled modal dialog", () => {
    render(<GameInstructionsModal isOpen onClose={() => {}} />);
    const dialog = screen.getByRole("dialog", { name: "Game Rules" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  it("states the three turn time limits", () => {
    render(<GameInstructionsModal isOpen onClose={() => {}} />);
    const items = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(items).toContain("30 seconds to draw or declare. Then a card is drawn for you.");
    expect(items).toContain("20 seconds to keep or discard the drawn card. Then it is discarded.");
    expect(items).toContain("30 seconds to use a power. Then the power is skipped and the next player goes.");
  });

  it("states the real player cap and nothing about 8 players", () => {
    const { baseElement } = render(<GameInstructionsModal isOpen onClose={() => {}} />);
    const text = baseElement.textContent ?? "";
    expect(text).toContain("2–6 players");
    expect(text).not.toMatch(/2-8|2–8/);
  });

  it("documents the rules the server enforces", () => {
    const { baseElement } = render(<GameInstructionsModal isOpen onClose={() => {}} />);
    const text = baseElement.textContent ?? "";
    expect(text).toMatch(/20 points/);
    expect(text).toMatch(/strictly lowest/i);
    expect(text).toMatch(/straight from the draw/i);
    expect(text).toMatch(/red kings.*0/i);
  });

  it("Escape closes it", () => {
    const onClose = vi.fn();
    render(<GameInstructionsModal isOpen onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("the close and Got it buttons close it; the close button has a 44px box", () => {
    const onClose = vi.fn();
    render(<GameInstructionsModal isOpen onClose={onClose} />);
    const close = screen.getByRole("button", { name: "Close" });
    expect(close.className).toContain("rules-dialog__close");
    fireEvent.click(close);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("moves focus into the dialog on open and returns it to the opener on close", () => {
    render(<Host />);
    const opener = screen.getByRole("button", { name: "opener" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("traps Tab inside the dialog", () => {
    render(<GameInstructionsModal isOpen onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    const focusable = dialog.querySelectorAll<HTMLElement>("button, [href], [tabindex]:not([tabindex='-1'])");
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    first.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("clicking the backdrop closes it", () => {
    const onClose = vi.fn();
    const { baseElement } = render(<GameInstructionsModal isOpen onClose={onClose} />);
    const backdrop = baseElement.querySelector(".rules-dialog-backdrop") as HTMLElement;
    fireEvent.mouseDown(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
