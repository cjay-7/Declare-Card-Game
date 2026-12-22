import { describe, it, expect } from "vitest";
import { swapText } from "../swapText";

const names: Record<string, string> = { me: "Jay", m: "Maya", b: "Bot1" };
const nameOf = (id: string) => names[id];
const swap = (byId: string, a: string, ai: number, b: string, bi: number) => ({
  id: 1, power: "Q", byId, byName: names[byId], a: { playerId: a, index: ai }, b: { playerId: b, index: bi },
});

describe("swapText", () => {
  it("names both cards by owner and position, from my point of view", () => {
    expect(swapText(swap("m", "b", 1, "me", 2), "me", nameOf)).toBe("Maya swapped Bot1's card 2 with your card 3");
    expect(swapText(swap("me", "me", 0, "b", 3), "me", nameOf)).toBe("You swapped your card 1 with Bot1's card 4");
    expect(swapText(swap("m", "m", 0, "b", 0), "me", nameOf)).toBe("Maya swapped their own card 1 with Bot1's card 1");
  });

  it("shortens very long names so the card positions stay on screen", () => {
    const long = { id: 2, power: "Q" as const, byId: "x", byName: "Maximiliana-Longname", a: { playerId: "y", index: 1 }, b: { playerId: "me", index: 2 } };
    const text = swapText(long, "me", () => "Bartholomew Jones");
    expect(text).toBe("Maximilia… swapped Bartholom…'s card 2 with your card 3");
  });
});
