/** Which --power-* token a card rank's power uses (see DESIGN.md: colour = power). */
export type PowerColorKey = "plain" | "peek" | "spy" | "skip" | "blind" | "seen" | "zero";

export function powerColorKey(rank: string | null | undefined, suit?: string): PowerColorKey {
  switch (rank) {
    case "7":
    case "8":
      return "peek";
    case "9":
    case "10":
      return "spy";
    case "J":
      return "skip";
    case "Q":
      return "blind";
    case "K":
      return suit === "hearts" || suit === "diamonds" ? "zero" : "seen";
    default:
      return "plain";
  }
}

/** CSS colour for a power's ring, caption or notification. */
export function powerColor(rank: string | null | undefined, suit?: string): string {
  return `var(--power-${powerColorKey(rank, suit)})`;
}
