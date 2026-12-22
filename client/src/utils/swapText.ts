import type { SwapEvent } from "../contexts/GameContext";

/** Names past this length are cut with "…" so the card positions at the end of the line stay readable. */
export const SWAP_NAME_MAX = 10;
const short = (name: string) => (name.length > SWAP_NAME_MAX ? `${name.slice(0, SWAP_NAME_MAX - 1).trimEnd()}…` : name);

/** The line under the piles: "Maya swapped Bot1's card 2 with your card 3". */
export function swapText(swap: SwapEvent, myId: string | undefined, nameOf: (id: string) => string): string {
  const who = swap.byId === myId ? "You" : short(swap.byName);
  const owner = (id: string) => (id === myId ? "your" : id === swap.byId ? "their own" : `${short(nameOf(id))}'s`);
  return `${who} swapped ${owner(swap.a.playerId)} card ${swap.a.index + 1} with ${owner(swap.b.playerId)} card ${swap.b.index + 1}`;
}
