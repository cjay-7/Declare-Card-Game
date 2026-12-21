import type { SwapEvent } from "../contexts/GameContext";

/** The line under the piles: "Maya swapped Bot1's card 2 with your card 3". */
export function swapText(swap: SwapEvent, myId: string | undefined, nameOf: (id: string) => string): string {
  const who = swap.byId === myId ? "You" : swap.byName;
  const owner = (id: string) => (id === myId ? "your" : id === swap.byId ? "their own" : `${nameOf(id)}'s`);
  return `${who} swapped ${owner(swap.a.playerId)} card ${swap.a.index + 1} with ${owner(swap.b.playerId)} card ${swap.b.index + 1}`;
}
