import type { CSSProperties } from "react";

type WordmarkSize = "sm" | "md" | "lg";

interface WordmarkProps {
  size?: WordmarkSize;
  showMark?: boolean;
  className?: string;
}

// Font size, hard-shadow offset (6px at lg per the design handoff) and mark height.
const SIZES: Record<WordmarkSize, { fontSize: string; offset: string; mark: string }> = {
  sm: { fontSize: "1.25rem", offset: "2px", mark: "1.75rem" },
  md: { fontSize: "2.5rem", offset: "4px", mark: "3.25rem" },
  lg: { fontSize: "6.75rem", offset: "6px", mark: "7rem" },
};

export function Wordmark({ size = "md", showMark = true, className }: WordmarkProps) {
  const s = SIZES[size];
  const textStyle: CSSProperties = {
    fontFamily: "var(--font-display)",
    color: "var(--primary)",
    fontSize: s.fontSize,
    lineHeight: 1,
    textShadow: `${s.offset} ${s.offset} 0 var(--declare)`,
  };

  return (
    <span
      className={["inline-flex items-center gap-3", className].filter(Boolean).join(" ")}
      data-size={size}
    >
      {showMark && (
        <img src="/logo-mark.svg" alt="" style={{ height: s.mark, width: "auto" }} />
      )}
      <span style={textStyle}>DECLARE</span>
    </span>
  );
}

export default Wordmark;
