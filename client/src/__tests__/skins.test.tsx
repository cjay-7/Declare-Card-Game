import { render, screen, act } from "@testing-library/react";
import "@testing-library/jest-dom";
import { describe, it, expect, beforeEach } from "vitest";
import Card from "../components/Card";
import { SkinProvider, useSkin } from "../skins/SkinContext";
import { SKINS, SKIN_IDS, DEFAULT_SKIN, isSkinId } from "../skins";

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("skin registry", () => {
  it("ships Classic and Declare, and defaults to Declare", () => {
    expect(SKIN_IDS.sort()).toEqual(["classic", "declare"]);
    expect(DEFAULT_SKIN).toBe("declare");
    expect(isSkinId("classic")).toBe(true);
    expect(isSkinId("nope")).toBe(false);
    expect(isSkinId("constructor")).toBe(false);
  });

  it("gives every skin a back image, a face component and a ring", () => {
    for (const skin of Object.values(SKINS)) {
      expect(skin.backSrc).toMatch(/\.svg$/);
      expect(typeof skin.Face).toBe("function");
      expect(skin.ring("red")).toHaveProperty("boxShadow");
    }
  });
});

describe("Classic skin keeps the original deck", () => {
  it("draws face-up cards from the original SVGs", () => {
    const { container } = render(
      <SkinProvider initialSkin="classic">
        <Card suit="hearts" rank="A" isRevealed={true} />
      </SkinProvider>
    );
    expect(screen.getByRole("img", { name: "Ace of hearts" })).toBeInTheDocument();
    expect(container.querySelector("img")).toHaveAttribute("src", "/cards/AH.svg");
    expect(screen.getByRole("img")).toHaveAttribute("data-skin", "classic");
  });

  it("uses T for ten, as the deck files do", () => {
    const { container } = render(
      <SkinProvider initialSkin="classic">
        <Card suit="spades" rank="10" isRevealed={true} />
      </SkinProvider>
    );
    expect(container.querySelector("img")).toHaveAttribute("src", "/cards/TS.svg");
  });

  it("keeps the original blue back", () => {
    const { container } = render(
      <SkinProvider initialSkin="classic">
        <Card isRevealed={false} />
      </SkinProvider>
    );
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/cards/BLUE_BACK.svg"
    );
  });
});

describe("Declare skin", () => {
  it("is used with no provider and has its own back", () => {
    const { container } = render(<Card isRevealed={false} />);
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "/skins/declare/card-back.svg"
    );
    expect(screen.getByRole("img")).toHaveAttribute("data-skin", "declare");
  });
});

describe("SkinProvider", () => {
  const Probe = () => {
    const { skin, setSkin } = useSkin();
    return (
      <button onClick={() => setSkin("classic")} data-testid="probe">
        {skin.id}
      </button>
    );
  };

  it("starts from ?skin= and remembers it", () => {
    window.history.replaceState({}, "", "/?skin=classic");
    render(<SkinProvider><Probe /></SkinProvider>);
    expect(screen.getByTestId("probe")).toHaveTextContent("classic");
    expect(localStorage.getItem("declare.skin")).toBe("classic");
  });

  it("falls back to the saved choice, then the default; ignores junk", () => {
    window.history.replaceState({}, "", "/?skin=__proto__");
    localStorage.setItem("declare.skin", "classic");
    const first = render(<SkinProvider><Probe /></SkinProvider>);
    expect(screen.getByTestId("probe")).toHaveTextContent("classic");
    first.unmount();

    localStorage.setItem("declare.skin", "bogus");
    render(<SkinProvider><Probe /></SkinProvider>);
    expect(screen.getByTestId("probe")).toHaveTextContent("declare");
  });

  it("switches skin at runtime and saves it", () => {
    render(<SkinProvider initialSkin="declare"><Probe /></SkinProvider>);
    act(() => screen.getByTestId("probe").click());
    expect(screen.getByTestId("probe")).toHaveTextContent("classic");
    expect(localStorage.getItem("declare.skin")).toBe("classic");
  });
});
