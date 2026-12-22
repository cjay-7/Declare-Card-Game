import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Card } from "../../utils/cardUtils";

interface DeclarationModeProps {
  cards: (Card | null)[];
  onConfirm: (declaredRanks: string[]) => void;
  onCancel: () => void;
}

// Black and red Kings are separate options because they score differently; both declare as "K".
const RANK_OPTIONS = [
  { value: "A", points: 1 },
  { value: "2", points: 2 },
  { value: "3", points: 3 },
  { value: "4", points: 4 },
  { value: "5", points: 5 },
  { value: "6", points: 6 },
  { value: "7", points: 7 },
  { value: "8", points: 8 },
  { value: "9", points: 9 },
  { value: "10", points: 10 },
  { value: "J", points: 11 },
  { value: "Q", points: 12 },
  { value: "K black", points: 13 },
  { value: "K red", points: 0 },
];

/**
 * Declare-your-hand dialog. One shared rank palette fills the active card slot and
 * advances to the next empty one, so the whole step fits on any screen without scrolling.
 */
export const DeclarationMode: React.FC<DeclarationModeProps> = ({ cards, onConfirm, onCancel }) => {
  const [selectedRanks, setSelectedRanks] = useState<string[]>(() => new Array(cards.length).fill(""));
  const actualIndices = cards.map((c, i) => (c !== null ? i : -1)).filter((i) => i >= 0);
  const [active, setActive] = useState<number>(actualIndices[0] ?? 0);
  const firstPaletteButton = useRef<HTMLButtonElement>(null);

  const canConfirm = actualIndices.every((i) => !!selectedRanks[i]);
  const total = actualIndices.reduce(
    (sum, i) => sum + (RANK_OPTIONS.find((o) => o.value === selectedRanks[i])?.points ?? 0),
    0
  );

  useEffect(() => {
    firstPaletteButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCancel();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const pick = (rank: string) => {
    const next = [...selectedRanks];
    next[active] = rank;
    setSelectedRanks(next);
    // Move on to the next card that still needs a rank
    const following = actualIndices.find((i) => i !== active && !next[i] && i > active)
      ?? actualIndices.find((i) => i !== active && !next[i]);
    if (following !== undefined) setActive(following);
  };

  const confirm = () => {
    if (!canConfirm) return;
    onConfirm(actualIndices.map((i) => (selectedRanks[i]?.startsWith("K") ? "K" : selectedRanks[i])));
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center p-2 bg-[color-mix(in_srgb,var(--ink)_80%,transparent)]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="declare-title"
        className="w-full max-w-md max-h-[96dvh] overflow-hidden rounded-2xl border border-outline bg-surface-container text-on-surface p-3"
        style={{ boxShadow: "var(--elevation-3)" }}
      >
        <h2 id="declare-title" className="text-lg font-semibold leading-tight">
          Declare your hand
        </h2>
        <p className="text-xs text-on-surface-variant mb-2">Pick the rank of each card, left to right, top to bottom.</p>

        <div className="grid grid-cols-4 gap-1.5 mb-2" role="group" aria-label="Your cards">
          {cards.map((card, i) =>
            card === null ? (
              <div
                key={i}
                className="min-h-[44px] rounded-lg border border-dashed border-outline flex flex-col items-center justify-center text-[10px] text-on-surface-variant"
              >
                <span>Eliminated</span>
                <span className="text-success-fg font-semibold">0 pts</span>
              </div>
            ) : (
              <button
                key={i}
                type="button"
                onClick={() => setActive(i)}
                aria-pressed={active === i}
                aria-label={`Card ${i + 1}${selectedRanks[i] ? `: ${selectedRanks[i]}` : ", not chosen"}`}
                className={`min-h-[44px] rounded-lg border-2 flex flex-col items-center justify-center font-bold ${
                  active === i
                    ? "border-[var(--primary)] bg-surface-container-highest"
                    : "border-outline bg-surface-container-high"
                }`}
              >
                <span className="text-[10px] font-normal text-on-surface-variant">Card {i + 1}</span>
                <span className="text-base leading-none">{selectedRanks[i] || "?"}</span>
              </button>
            )
          )}
        </div>

        <div className="grid grid-cols-7 gap-1" role="group" aria-label="Rank">
          {RANK_OPTIONS.map((opt, idx) => (
            <button
              key={opt.value}
              ref={idx === 0 ? firstPaletteButton : undefined}
              type="button"
              onClick={() => pick(opt.value)}
              className={`min-h-[44px] rounded-md flex flex-col items-center justify-center font-bold ${
                selectedRanks[active] === opt.value
                  ? "bg-[var(--primary)] text-[var(--on-primary)]"
                  : "bg-surface-container-highest hover:bg-surface-container-high text-on-surface"
              }`}
            >
              <span className={`${opt.value.length > 2 ? "text-[11px]" : "text-sm"} leading-none`}>{opt.value}</span>
              <span className="text-[9px] font-normal text-warning leading-tight">{opt.points}pt</span>
            </button>
          ))}
        </div>

        <div className="mt-2 text-center text-sm min-h-[1.25rem]">
          {canConfirm && <span className="text-warning font-bold">Total: {total} points</span>}
        </div>

        <div className="mt-1 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 min-h-[44px] rounded-lg bg-surface-container-highest hover:bg-surface-container-high text-on-surface font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={!canConfirm}
            className={`flex-1 min-h-[44px] rounded-lg font-bold ${
              canConfirm
                ? "bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)]"
                : "bg-surface-container-highest text-on-surface-variant cursor-not-allowed"
            }`}
          >
            Declare ({actualIndices.length} cards)
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
