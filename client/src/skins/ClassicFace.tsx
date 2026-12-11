import React from "react";
import { getCardImagePath } from "../utils/cardImageUtils";
import type { CardFaceProps } from "./types";

/** The original deck: one cardsJS SVG per card (public/cards/*.svg). */
const ClassicFace: React.FC<CardFaceProps> = ({ suit, rank, label }) => (
  <img
    src={getCardImagePath(suit, rank, true)}
    alt={label}
    className="card w-full h-full object-contain"
  />
);

export default ClassicFace;
