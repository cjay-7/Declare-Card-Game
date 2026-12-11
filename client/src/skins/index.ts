import type { CardSkin, SkinId } from "./types";
import ClassicFace from "./ClassicFace";
import CardFace from "../components/CardFace";

export type { CardSkin, SkinId } from "./types";

/** Soft amber/purple glows the Classic deck always used. */
const classicRing = (color: string) => ({
  boxShadow: `0 0 6px ${color}, 0 0 12px ${color}, inset 0 0 8px rgba(255, 255, 255, 0.08)`,
});

/** Flat 3px ring over the hard card shadow. */
const declareRing = (color: string) => ({
  boxShadow: `0 0 0 3px ${color}, var(--shadow-card)`,
});

export const SKINS: Record<SkinId, CardSkin> = {
  classic: {
    id: "classic",
    name: "Classic",
    description: "The original white deck.",
    backSrc: "/cards/BLUE_BACK.svg",
    Face: ClassicFace,
    ring: classicRing,
  },
  declare: {
    id: "declare",
    name: "Declare",
    description: "Flat colour fields, one mascot per power.",
    backSrc: "/skins/declare/card-back.svg",
    Face: CardFace,
    ring: declareRing,
  },
};

export const DEFAULT_SKIN: SkinId = "declare";
export const SKIN_IDS = Object.keys(SKINS) as SkinId[];

export function isSkinId(value: unknown): value is SkinId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SKINS, value);
}
