import type React from "react";
import type { CardRank, CardSuit } from "../components/Card";

export type SkinId = "classic" | "declare";

export interface CardFaceProps {
  suit: CardSuit;
  rank: CardRank;
  /** Accessible name, e.g. "Ace of hearts". Skins whose face is an image use it as alt text. */
  label: string;
  /** In a hand: powers only work from a discard, so the skin crosses the power out. */
  powerless?: boolean;
}

/**
 * A card skin: how a card looks, nothing about how it plays.
 * To add one, create the face component (and a back image), register it in
 * ./index.ts, and scope any CSS to [data-skin="<id>"] in index.css.
 */
export interface CardSkin {
  id: SkinId;
  name: string;
  description: string;
  /** Image used for every face-down card */
  backSrc: string;
  /** Face-up artwork, filling the card box */
  Face: React.ComponentType<CardFaceProps>;
  /** Highlight/selection ring for this skin; undefined = no ring */
  ring: (color: string) => React.CSSProperties;
}
