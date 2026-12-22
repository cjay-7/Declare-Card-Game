// client/src/components/Icon.tsx
// Small stroke icon set (Lucide-style, 24px grid). Colour comes only from
// currentColor, so an icon takes the text colour of wherever it is placed.

type Shape =
  | { kind: "path"; d: string }
  | { kind: "circle"; cx: number; cy: number; r: number }
  | { kind: "rect"; x: number; y: number; width: number; height: number; rx?: number };

const path = (d: string): Shape => ({ kind: "path", d });
const circle = (cx: number, cy: number, r: number): Shape => ({ kind: "circle", cx, cy, r });
const rect = (x: number, y: number, width: number, height: number, rx?: number): Shape => ({
  kind: "rect",
  x,
  y,
  width,
  height,
  rx,
});

const ICONS = {
  eye: [path("M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"), circle(12, 12, 3)],
  swap: [path("M7 4 3 8l4 4"), path("M3 8h14"), path("m17 20 4-4-4-4"), path("M21 16H7")],
  skip: [path("M5 4l10 8-10 8z"), path("M19 5v14")],
  target: [circle(12, 12, 9), circle(12, 12, 5), circle(12, 12, 1)],
  check: [path("M20 6 9 17l-5-5")],
  cross: [path("M18 6 6 18"), path("m6 6 12 12")],
  menu: [path("M4 6h16"), path("M4 12h16"), path("M4 18h16")],
  crown: [path("M3 8l4.5 4L12 6l4.5 6L21 8l-2 11H5L3 8z")],
  spade: [path("M12 3C9 7 5 9.5 5 13.5A3.5 3.5 0 0 0 12 15a3.5 3.5 0 0 0 7-1.5C19 9.5 15 7 12 3z"), path("M12 15v6")],
  heart: [path("M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z")],
  hourglass: [
    path("M6 2h12"),
    path("M6 22h12"),
    path("M7 2c0 5 5 5 5 10s-5 5-5 10"),
    path("M17 2c0 5-5 5-5 10s5 5 5 10"),
  ],
  bolt: [path("M13 2 3 14h9l-1 8 10-12h-9l1-8z")],
  shield: [path("M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z")],
  trophy: [
    path("M8 21h8"),
    path("M12 17v4"),
    path("M7 4h10v5a5 5 0 0 1-10 0V4z"),
    path("M7 6H4v1a3 3 0 0 0 3 3"),
    path("M17 6h3v1a3 3 0 0 1-3 3"),
  ],
  info: [circle(12, 12, 10), path("M12 16v-4"), path("M12 8h.01")],
  help: [circle(12, 12, 10), path("M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4.5"), path("M12 17.5h.01")],
  warning: [
    path("M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"),
    path("M12 9v4"),
    path("M12 17h.01"),
  ],
  "arrow-right": [path("M5 12h14"), path("m12 5 7 7-7 7")],
  play: [path("M6 4l14 8-14 8z")],
  refresh: [path("M21 12a9 9 0 1 1-2.6-6.4"), path("M21 4v5h-5")],
  users: [
    circle(9, 8, 4),
    path("M2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1"),
    path("M16 4a4 4 0 0 1 0 8"),
    path("M22 21v-1a6 6 0 0 0-4-5.6"),
  ],
  copy: [rect(9, 9, 13, 13, 2), path("M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1")],
  logout: [
    path("M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"),
    path("m16 17 5-5-5-5"),
    path("M21 12H9"),
  ],
  // Table menu: Sound on / off (Lucide volume-2 / volume-x)
  sound: [
    path("M11 5 6 9H2v6h4l5 4V5z"),
    path("M15.5 8.5a5 5 0 0 1 0 7"),
    path("M19 5a10 10 0 0 1 0 14"),
  ],
  "sound-off": [path("M11 5 6 9H2v6h4l5 4V5z"), path("m22 9-6 6"), path("m16 9 6 6")],
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof ICONS;

/** Every registry name, in declaration order. */
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export function Icon({
  name,
  size = 16,
  title,
  className,
}: {
  name: IconName;
  size?: number;
  title?: string;
  className?: string;
}) {
  const decorative = title === undefined;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden={decorative ? "true" : undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : title}
      focusable="false"
      style={{ display: "inline-block", verticalAlign: "middle", flexShrink: 0 }}
    >
      {title !== undefined && <title>{title}</title>}
      {ICONS[name].map((s, i) => {
        if (s.kind === "path") return <path key={i} d={s.d} />;
        if (s.kind === "circle") return <circle key={i} cx={s.cx} cy={s.cy} r={s.r} />;
        return (
          <rect key={i} x={s.x} y={s.y} width={s.width} height={s.height} rx={s.rx} />
        );
      })}
    </svg>
  );
}

export default Icon;
