import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SRC_DIR } from "../design/scan";
const read = (rel: string) => readFileSync(join(SRC_DIR, rel), "utf8");
import NotificationSystem from "../../components/NotificationSystem";

const n = (id: string, type: "info" | "success" | "warning" | "error", message: string) => ({ id, type, message });

describe("NotificationSystem live region", () => {
  it("the toast stack is a polite status region that stays mounted when empty", () => {
    const { rerender } = render(<NotificationSystem notifications={[]} removeNotification={() => {}} />);
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    rerender(<NotificationSystem notifications={[n("1", "info", "Opponent drew a card")]} removeNotification={() => {}} />);
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toHaveTextContent("Opponent drew a card");
  });

  it("error toasts are announced as alerts", () => {
    render(
      <NotificationSystem
        notifications={[n("1", "error", "Wrong elimination, penalty card"), n("2", "success", "Nice")]}
        removeNotification={() => {}}
      />
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Wrong elimination, penalty card");
    expect(screen.getByRole("status")).toHaveTextContent("Nice");
  });

  it("animate-slideIn is defined in notifications.css with a reduced-motion opt-out, tokens only", () => {
    const css = read("components/notifications.css");
    expect(css).toMatch(/\.animate-slideIn\s*\{[^}]*animation:/);
    expect(css).toMatch(/@keyframes\s+[\w-]*slide/);
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce[\s\S]*animation:\s*none/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});
