// client/src/components/Card.tsx - Updated with swipe gestures and enhanced design
import React, { useState, useEffect, useMemo, useId } from "react";
import { useSkin } from "../skins/SkinContext";
import "./card.css";

/**
 * Represents the possible suits for a playing card
 */
export type CardSuit = "hearts" | "diamonds" | "clubs" | "spades";

/**
 * Represents the possible ranks for a playing card
 */
export type CardRank =
  | "A"
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "10"
  | "J"
  | "Q"
  | "K";

/**
 * Represents the possible animation types for card interactions
 */
export type CardAnimation = "draw" | "discard" | "swap" | "reveal" | "none";

/**
 * The power a card is the target of (its ring colour and label): matches the --power-* tokens.
 */
export type PowerTargetKind = "peek" | "spy" | "skip" | "blind" | "seen" | "zero";

const POWER_TARGET_LABEL: Record<PowerTargetKind, string> = {
  peek: "Peek",
  spy: "Spy",
  skip: "Skip",
  blind: "Blind swap",
  seen: "Seen swap",
  zero: "Zero",
};

const RANK_WORD: Record<CardRank, string> = {
  A: "Ace",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
  "6": "6",
  "7": "7",
  "8": "8",
  "9": "9",
  "10": "10",
  J: "Jack",
  Q: "Queen",
  K: "King",
};

/** Spoken name of a card, e.g. "King of hearts", "10 of spades". */
function cardName(rank: CardRank, suit: CardSuit): string {
  return `${RANK_WORD[rank]} of ${suit}`;
}

const FACE_DOWN_NAME = "Face-down card";

/**
 * Animation configuration constants
 */
const ANIMATION_DURATION_MS = 500;

/**
 * Props for the Card component
 *
 * @interface CardProps
 * @property {CardSuit} [suit] - The suit of the card (hearts, diamonds, clubs, spades)
 * @property {CardRank} [rank] - The rank of the card (A, 2-10, J, Q, K)
 * @property {boolean} [isRevealed=false] - Whether the card is face-up and visible
 * @property {boolean} [isSelected=false] - Whether the card is currently selected (older name of `selected`)
 * @property {boolean} [selected] - Whether the card is currently selected; wins over `isSelected` when set
 * @property {PowerTargetKind} [powerTarget] - The power this card is a target of (Declare skin: ring + label)
 * @property {boolean|null} [isHighlighted=false] - Whether the card should be highlighted (for power usage)
 * @property {() => void} [onClick] - Callback function when the card is clicked
 * @property {CardAnimation} [animate="none"] - Animation type to apply to the card
 * @property {() => void} [onSwipeDown] - Callback function when card is swiped down (for discard)
 * @property {boolean} [swipeable=false] - Whether the card can be swiped to discard
 */
interface CardProps {
  suit?: CardSuit;
  rank?: CardRank;
  isRevealed?: boolean;
  isSelected?: boolean;
  /** Selected: 3px marigold ring, aria-pressed and data-selected. Falls back to `isSelected`. */
  selected?: boolean;
  isHighlighted?: boolean | null;
  /** Target of a power: data-power-target, and on the Declare skin a ring in that power's colour and a label. */
  powerTarget?: PowerTargetKind;
  /** CSS colour for the highlight ring, e.g. "var(--power-spy)". Defaults to marigold. */
  highlightColor?: string;
  onClick?: () => void;
  /** Rewrites the spoken name, e.g. to say what activating the card does. Receives "7 of hearts". */
  describe?: (cardName: string) => string;
  animate?: CardAnimation;
  onSwipeDown?: () => void;
  swipeable?: boolean;
  /** The card sits in a hand, where its power does nothing: the face crosses the power out. */
  powerless?: boolean;
}

/**
 * Card component for displaying playing cards in the Declare card game.
 *
 * This component handles both face-down (unrevealed) and face-up (revealed) card states,
 * with support for animations, selection highlighting, and power usage highlighting.
 * The component is fully accessible with proper ARIA labels and keyboard support.
 *
 * @param {CardProps} props - The component props
 * @returns {JSX.Element} The rendered card component
 *
 * @example
 * ```tsx
 * <Card
 *   suit="hearts"
 *   rank="A"
 *   isRevealed={true}
 *   isSelected={false}
 *   onClick={() => console.log('Card clicked')}
 *   animate="draw"
 * />
 * ```
 */
const Card: React.FC<CardProps> = ({
  suit,
  rank,
  isRevealed = false,
  isSelected = false,
  selected,
  isHighlighted = false,
  powerTarget,
  highlightColor,
  onClick,
  describe,
  animate = "none",
  onSwipeDown,
  swipeable = false,
  powerless = false,
}) => {
  const isCardSelected = selected ?? isSelected;
  const isInteractive = !!onClick;
  const targetLabelId = useId();
  const [animationClass, setAnimationClass] = useState("");
  const [swipeState, setSwipeState] = useState<{
    isSwiping: boolean;
    startY: number;
    startX: number;
    currentY: number;
    currentX: number;
  } | null>(null);

  /**
   * Maps animation types to their corresponding CSS classes
   */
  const getAnimationClass = (animationType: CardAnimation): string => {
    switch (animationType) {
      case "draw":
        return "animate-cardDraw";
      case "discard":
        return "animate-cardDiscard";
      case "swap":
        return "animate-cardSwap";
      case "reveal":
        return "animate-cardFlip";
      default:
        return "";
    }
  };


  /**
   * Generates the CSS classes for card styling based on current state
   * Memoized to prevent unnecessary recalculations on every render
   */
  const cardStyles = useMemo((): string => {
    // Fixed dimensions for all cards - uniform size regardless of state
    // overflow-hidden ensures inner content doesn't affect outer size
    // Revealed cards are 10% smaller, hidden cards use uniform-card
    const sizeClass = isRevealed ? "revealed-card-size" : "uniform-card";
    const baseStyles =
      `${sizeClass} rounded-lg shadow-lg ${isInteractive ? "cursor-pointer" : ""} transform transition-all duration-200 hover:scale-105 hover:shadow-xl hover:-translate-y-0.5 box-border flex-shrink-0 overflow-hidden`;
    // Only add border for revealed cards, hidden cards have no border
    // Nice rounded borders for revealed cards with elegant styling
    const borderStyles = isRevealed
      ? "revealed-card-border"
      : "";
    const backgroundStyles = isRevealed
      ? "bg-white"
      : "bg-transparent";
    const selectionStyles = isCardSelected
      ? "shadow-lg"
      : "";
    const highlightStyles = isHighlighted
      ? "shadow-lg"
      : "";
    const tempRevealGlow =
      isRevealed && isHighlighted
        ? "shadow-lg"
        : "";
    const animationStyles = animationClass;
    const pulseStyles = isHighlighted ? "animate-soft-pulse" : "";
    const bounceStyles = "";

    return [
      baseStyles,
      borderStyles,
      backgroundStyles,
      selectionStyles,
      highlightStyles,
      tempRevealGlow,
      animationStyles,
      pulseStyles,
      bounceStyles,
    ]
      .filter(Boolean)
      .join(" ");
  }, [isRevealed, isCardSelected, isHighlighted, animationClass, isInteractive]);

  // Use Tailwind responsive classes with explicit sizing - same for all cards
  // Note: uniform-card CSS class enforces the dimensions with !important
  const dimensionClasses = "w-20 h-32 md:w-24 md:h-36 lg:w-28 lg:h-44";

  /**
   * Calculates swipe transform styles
   */
  const swipeTransform = useMemo((): React.CSSProperties => {
    if (!swipeState) return {};
    
    const deltaX = swipeState.currentX - swipeState.startX;
    const deltaY = swipeState.currentY - swipeState.startY;
    const opacity = Math.max(0.3, 1 - Math.abs(deltaX) / 150);
    
    return {
      transform: `translate(${deltaX}px, ${deltaY}px)`,
      opacity,
      transition: swipeState.isSwiping ? 'none' : 'transform 0.2s ease-out, opacity 0.2s ease-out',
    };
  }, [swipeState]);

  /**
   * Glow style for selected/highlighted states (replaces harsh borders/rings)
   */
  // Selected = marigold; a power target uses the active power's colour. The ring's look is the skin's.
  const { skin } = useSkin();
  const swipeHintClass =
    skin.id === "classic" ? "text-red-600 bg-white/90" : "text-ink bg-cream";
  // Power-target visuals are the Declare skin's; Classic renders as it always has.
  const showPowerTarget = powerTarget !== undefined && skin.id !== "classic";
  const glowStyle = useMemo((): React.CSSProperties | undefined => {
    const ring = isCardSelected
      ? skin.ring("var(--primary)")
      : showPowerTarget
        ? skin.ring(`var(--power-${powerTarget})`)
        : isHighlighted
          ? skin.ring(highlightColor ?? "var(--primary)")
          : undefined;
    if (!ring) return undefined;
    // Also expose the ring as a custom property so the keyboard focus ring can sit outside it
    // instead of replacing it (see card.css).
    return { ...ring, ["--card-ring-inline" as string]: ring.boxShadow } as React.CSSProperties;
  }, [isCardSelected, showPowerTarget, powerTarget, isHighlighted, highlightColor, skin]);

  /**
   * Handles animation state changes
   */
  useEffect(() => {
    if (animate !== "none") {
      const animationClass = getAnimationClass(animate);
      setAnimationClass(animationClass);

      // Reset animation after it completes
      const timer = setTimeout(() => {
        setAnimationClass("");
      }, ANIMATION_DURATION_MS);

      return () => clearTimeout(timer);
    }
  }, [animate]);

  /**
   * Handles keyboard interactions for accessibility
   */
  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onClick?.();
    }
  };

  /**
   * Handles touch start for swipe detection
   */
  const handleTouchStart = (event: React.TouchEvent): void => {
    if (!swipeable || !onSwipeDown) return;
    
    const touch = event.touches[0];
    setSwipeState({
      isSwiping: true,
      startY: touch.clientY,
      startX: touch.clientX,
      currentY: touch.clientY,
      currentX: touch.clientX,
    });
  };

  /**
   * Handles touch move for swipe feedback
   */
  const handleTouchMove = (event: React.TouchEvent): void => {
    if (!swipeable || !onSwipeDown || !swipeState) return;
    
    const touch = event.touches[0];
    setSwipeState({
      ...swipeState,
      currentY: touch.clientY,
      currentX: touch.clientX,
    });
  };

  /**
   * Handles touch end for swipe completion
   */
  const handleTouchEnd = (): void => {
    if (!swipeable || !onSwipeDown || !swipeState) return;

    const deltaX = swipeState.currentX - swipeState.startX;
    const deltaY = Math.abs(swipeState.currentY - swipeState.startY);

    // Swipe right threshold: 50px right, less than 30px vertical
    if (deltaX > 50 && deltaY < 30) {
      // Valid swipe right - trigger discard
      onSwipeDown();
    }

    // Reset swipe state (with slight delay for visual feedback)
    setTimeout(() => {
      setSwipeState(null);
    }, 100);
  };

  /**
   * Generates accessible label for the card
   */
  const getAccessibleLabel = (): string => {
    if (!isRevealed) {
      return FACE_DOWN_NAME;
    }
    if (!suit || !rank) {
      return "Empty card slot";
    }
    const name = cardName(rank, suit);
    return describe ? describe(name) : name;
  };

  /**
   * Validates card props and handles edge cases
   */
  const validateProps = (): boolean => {
    // If revealed, suit and rank should be provided
    if (isRevealed && (!suit || !rank)) {
      console.warn("Card is revealed but missing suit or rank");
      return false;
    }
    return true;
  };

  // Validate props before rendering
  if (!validateProps()) {
    return (
      <div className="w-16 h-24 bg-gray-300 rounded shadow flex items-center justify-center">
        <span className="text-xs text-gray-600">Invalid</span>
      </div>
    );
  }

  const stateAttrs = {
    "data-skin": skin.id,
    "data-selected": isCardSelected ? "true" : undefined,
    "data-power-target": powerTarget,
    "data-reveal": isRevealed && animate === "reveal" ? "true" : undefined,
    "aria-label": getAccessibleLabel(),
    // Only a card you can act on is a button (and in the tab order); every other card is a labelled image.
    role: onClick ? "button" : "img",
    tabIndex: onClick ? 0 : undefined,
    onClick,
    onKeyDown: onClick ? handleKeyDown : undefined,
    "aria-pressed": onClick ? isCardSelected : undefined,
    "aria-describedby": showPowerTarget ? targetLabelId : undefined,
  };

  const targetLabel = showPowerTarget && powerTarget ? (
    <div className="card-target">
      <span
        id={targetLabelId}
        className="card-target__label"
        style={{ background: `var(--power-${powerTarget})` }}
      >
        {POWER_TARGET_LABEL[powerTarget]}
      </span>
    </div>
  ) : null;

  // If card is not revealed, show back side
  if (!isRevealed) {
    return (
      <div
        className={`card-root ${dimensionClasses} ${cardStyles} flex items-center justify-center relative`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        {...stateAttrs}
        style={{ ...swipeTransform, ...glowStyle }}
      >
        <img
          src={skin.backSrc}
          alt=""
          className="card w-full h-full object-contain"
        />
        {targetLabel}
        {swipeable && swipeState && swipeState.currentX - swipeState.startX > 20 && (
          <div className={`absolute bottom-2 left-0 right-0 text-center text-xs font-bold animate-soft-pulse rounded px-1 ${swipeHintClass}`}>
            → Swipe right to discard
          </div>
        )}
      </div>
    );
  }

  // Show revealed card with SVG image
  return (
    <div
      className={`card-root ${dimensionClasses} ${cardStyles} relative`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      {...stateAttrs}
      style={{ ...swipeTransform, ...glowStyle }}
    >
      <skin.Face
        suit={suit as CardSuit}
        rank={rank as CardRank}
        // The card element carries the name; the face is decorative so it is announced once.
        label=""
        powerless={powerless}
      />
      {targetLabel}
      {swipeable && swipeState && swipeState.currentX - swipeState.startX > 20 && (
        <div className={`absolute bottom-2 left-0 right-0 text-center text-xs font-bold animate-soft-pulse rounded px-1 ${swipeHintClass}`}>
          → Swipe right to discard
        </div>
      )}
    </div>
  );
};

export default Card;
