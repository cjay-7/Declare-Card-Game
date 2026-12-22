/**
 * Declare table layout: seats every player around a circle (you at the bottom),
 * keeps every hand a 2x2 grid, and picks the LARGEST opponent card width that fits
 * the viewport without overlaps. Pure function: call it from a resize observer.
 *
 * Ported from the generator that produced the design canvas, so the numbers match
 * the mockups exactly (phone 390x844, tablet 1180x820, desktop 1440x900).
 *
 * LOCAL DEVIATIONS from design-handoff/code/tableLayout.ts (v2). The strict search
 * below is the handoff code unchanged, so every reference output still holds; the
 * changes only apply when that search finds NOTHING at >= MIN_CARD, where the handoff
 * falls back to "minimum size and let the page scroll" (the app must never scroll):
 *   D1 relaxed pass: the piles may sit anywhere (not only on the centre line) and the
 *      pile card may shrink to MIN_CARD instead of 54px. Fixes 1024x600 and 800x480 at
 *      2/4/6 players, where the top-centre seat, the piles and your panel cannot stack
 *      in one column (handoff: 40px + scroll; here e.g. 1024x600 n=4 -> 66px).
 *   D2 compact rows: with 6 players the second row of the circle (the two upper side
 *      seats) may move up into the first row when it clears the top seat sideways.
 *      Fixes 390x700 and 360x640 at 6 players (three rows of seats do not fit).
 *   D3 your hand may shrink (2px steps, never below MIN_CARD) when D1+D2 still fail.
 *   D4 last resort: the floor drops to `minCard` (option, default MIN_CARD) instead of
 *      making the page taller. Callers pass a lower floor only where cards are not
 *      tapped (round over). 7-8 players use layoutTableAnyCount (best effort, no promise).
 *   D5 phone pass (portrait, W < 768, fit "phone"): even when the strict search fits, the
 *      piles may leave the centre line, and shrink in 4px steps but never below the strict
 *      result's pile card, if that gives the opponents bigger cards. Your hand is unchanged.
 *      E.g. 360x740 n=6 43 -> 47px, 360x640 n=4 47 -> 49px.
 *   D6 tap size: when the result's opponent cards are under TAP (44px, the tap-target rule),
 *      your hand shrinks in 2px steps (never below TAP) until theirs and the pile reach TAP,
 *      keeping the pile at least as big as before. E.g. 360x640 n=5/6 41 -> 44px (you 59).
 * Every result also reports `fit` so callers and tests can tell which pass produced it.
 */

export interface Rect { x: number; y: number; w: number; h: number }
export interface Seat { cx: number; cy: number }          // centre of an opponent's block (grid + name plate)
export interface TableLayout {
  cardW: number;          // opponent card width (px); height = cardH(cardW)
  youCardW: number;       // your own card width
  seats: Seat[];          // opponents in turn order after you, clockwise from your left
  deck: { cx: number; cy: number; cardW: number };      // draw + discard pair, centred
  zone: Rect;             // your hand panel
  flank: boolean;         // true: neighbours sit beside your panel (wide screens)
  /** Local: which pass produced this layout (see LOCAL DEVIATIONS). "overflow" = does not fit. */
  fit: "strict" | "phone" | "relaxed" | "overflow";
  /** Local: opponent columns the seats were widened for (empty: every block is 2 columns wide). */
  seatCols?: number[];
}

export const cardH = (w: number) => (w * 26) / 18;       // card aspect 18:26
export const GAP = 8;                                     // min space between blocks
export const MIN_CARD = 40;                               // never smaller (40×58)
/** Tap-target size (DESIGN.md "Targets >= 44px"): D6 lifts opponent cards to it where it can. */
export const TAP = 44;

/**
 * Opponent block = 2-row grid of `cols` columns, 4px apart (+3px glow padding each side),
 * + 6px gap + 22px name plate. Local: penalty cards add columns (LayoutOptions.seatCols) and
 * the block widens, so that opponent's cards keep the table's card size.
 */
export const blockSize = (w: number, cols = 2) => {
  const c = Math.max(2, Math.round(cols));
  return { w: c * w + (c - 1) * 4 + 6, h: 2 * cardH(w) + 4 + 6 + 6 + 22 };
};

/** Draw + discard block: two cards 12px apart, 20px caption row, 30px chip row. */
export const deckBlockSize = (dw: number) => ({ w: 2 * dw + 12, h: cardH(dw) + 20 + 30 });

/** Viewport → tuning. Landscape tablets/desktops "flank": neighbours sit beside your hand. */
export function viewParams(W: number, H: number, ownCols = 2, seatCols: number[] = []) {
  const landscape = W >= 768 && W > H * 1.1;
  const youW = landscape
    ? Math.min(120, Math.max(60, Math.round(H * 0.11)))
    : Math.min(96, Math.max(60, Math.round(W * 0.18)));
  const pad = W < 768 ? 8 : W < 1280 ? 24 : 40;
  const top = W < 768 ? 66 : 80;                          // below the top bar
  return { W, H, youW, pad, top, flank: landscape, ownCols: Math.max(2, Math.round(ownCols)), seatCols };
}
type View = ReturnType<typeof viewParams>;

export function zoneRect(v: View): Rect {
  const h = 2 * cardH(v.youW) + 8 + 24 + 4;               // 2 rows + gap + padding + border
  // Local: penalty cards add columns (ownCols) and the panel widens to keep them full size.
  const handW = v.ownCols * v.youW + (v.ownCols - 1) * 8;
  const w = v.flank ? handW + 80 + 80 + 20 + 20 + 4 : v.W - 32; // label 80 + Declare 80
  return { x: v.W / 2 - w / 2, y: v.H - 16 - h, w, h };
}

export const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;

/**
 * Local helper (not in the handoff): widest span centred on `cx`, inside [pad, W - pad],
 * whose horizontal band [top, bottom] keeps GAP from every rect. GameBoard uses it for the
 * one-line chip under the piles, which may be wider than the piles themselves.
 */
export function freeSpan(cx: number, top: number, bottom: number, W: number, pad: number, rects: Rect[]): number {
  let left = pad;
  let right = W - pad;
  for (const r of rects) {
    if (r.y >= bottom + GAP || r.y + r.h <= top - GAP) continue;
    if (r.x + r.w / 2 <= cx) left = Math.max(left, r.x + r.w + GAP);
    else right = Math.min(right, r.x - GAP);
  }
  return Math.max(0, 2 * Math.min(cx - left, right - cx));
}

/**
 * How many lines the table chip may use: 2 always fit its 30px row; on a narrow centre column
 * (6 players on a phone) it may grow downward to 6 lines, but only into space no seat, panel or
 * board edge uses. `x0..x1` is the chip's width, `top` its row's top, `H` the board height.
 */
export function chipLines(x0: number, x1: number, top: number, H: number, rects: Rect[]): number {
  let below = H;
  for (const r of rects) {
    if (r.x >= x1 || r.x + r.w <= x0) continue; // not under the chip
    if (r.y + r.h <= top) continue; // entirely above it
    below = Math.min(below, Math.max(top, r.y));
  }
  const room = below - top - GAP;
  return Math.max(2, Math.min(6, Math.floor((room - 6) / 13)));
}

interface PlaceOpts {
  /** Smallest pile card (handoff: 54). */
  deckMin: number;
  /** Piles may leave the vertical centre line (D1). */
  deckAnyX: boolean;
  /** Snap a row of seats up into the row above when they clear it sideways (D2). */
  compactRows: boolean;
  /** Try smaller pile cards (down to deckMin) when the preferred size has no free spot (D5). */
  deckShrink?: boolean;
}
const STRICT: PlaceOpts = { deckMin: 54, deckAnyX: false, compactRows: false };

/** D1 pile centres on a 4px grid, nearest to the table centre first (cached: the search asks often). */
const spotCache = new Map<string, Array<[number, number]>>();
function deckSpots(W: number, pad: number, top: number, bottom: number, mid: number, bw: number, bh: number) {
  const key = [W, pad, top, bottom, mid, bw, bh].join("|");
  let spots = spotCache.get(key);
  if (!spots) {
    const cands: Array<[number, number, number]> = [];
    for (let cy = Math.ceil(top + bh / 2); cy <= bottom - bh / 2; cy += 4)
      for (let cx = Math.ceil(pad + bw / 2); cx <= W - pad - bw / 2; cx += 4)
        cands.push([cx, cy, Math.hypot(cx - W / 2, cy - mid)]);
    cands.sort((a, c) => a[2] - c[2]);
    spots = cands.map(([cx, cy]) => [cx, cy] as [number, number]);
    if (spotCache.size > 64) spotCache.clear();
    spotCache.set(key, spots);
  }
  return spots;
}

function tryPlace(n: number, w: number, v: View, o: PlaceOpts = STRICT): TableLayout | null {
  const { W, H, pad, top } = v;
  const zone = zoneRect(v);
  const bottom = v.flank ? H - 16 : zone.y - 12;
  const b = blockSize(w);
  // Local: each seat's own width (penalty columns); 2 columns where seatCols says nothing.
  const bws = Array.from({ length: n - 1 }, (_, i) => blockSize(w, v.seatCols[i] ?? 2).w);

  // unit-circle positions for opponents; you are at 90° (bottom), others clockwise
  const u = Array.from({ length: n - 1 }, (_, i) => {
    const t = ((90 + (i + 1) * 360 / n) * Math.PI) / 180;
    return { x: Math.cos(t), y: Math.sin(t) };
  });
  const xs = u.map(p => p.x);
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  const y0 = top + b.h / 2, y1 = bottom - b.h / 2;
  if (y1 < y0) return null;
  // Each seat maps across its own range, so a 2-column seat sits where it always did.
  const cxs: number[] = [];
  for (let i = 0; i < u.length; i++) {
    const x0 = pad + bws[i] / 2, x1 = W - pad - bws[i] / 2;
    if (x1 < x0) return null;
    cxs.push(maxX - minX < 1e-6 ? W / 2 : x0 + ((u[i].x - minX) / (maxX - minX)) * (x1 - x0));
  }

  // D2: rows of equal y (top first); a row moves up to the row above if no seat of it
  // would overlap a seat of that row sideways. Strict mode keeps the circle's own y.
  const ey = u.map(p => p.y);
  if (o.compactRows) {
    const rowYs = [...new Set(u.map(p => Math.round(p.y * 1e6) / 1e6))].sort((a, c) => a - c);
    const inRow = (y: number) => u.map((p, i) => (Math.abs(p.y - y) < 1e-6 ? i : -1)).filter(i => i >= 0);
    for (let r = 1; r < rowYs.length; r++) {
      const above = inRow(rowYs[r - 1]).map(i => ({ i, y: ey[i] }));
      const row = inRow(rowYs[r]);
      const clear = row.every(i => above.every(a => Math.abs(cxs[i] - cxs[a.i]) >= (bws[i] + bws[a.i]) / 2 + GAP));
      if (clear && above.length) row.forEach(i => { ey[i] = above[0].y; });
    }
  }
  const [minY, maxY] = [Math.min(...ey), Math.max(...ey)];
  const mapY = (y: number) => (maxY - minY < 1e-6 ? y0 : y0 + ((y - minY) / (maxY - minY)) * (y1 - y0));
  const seats = u.map((_, i) => ({ cx: cxs[i], cy: mapY(ey[i]) }));

  const rects: Rect[] = [...seats.map((s, i) => ({ x: s.cx - bws[i] / 2, y: s.cy - b.h / 2, w: bws[i], h: b.h })), zone];
  const inBounds = (r: Rect) => r.y >= top - 1 && r.y + r.h <= H - 15;
  const fits = (rs: Rect[]) => rs.every(inBounds) && rs.every((a, i) => rs.slice(i + 1).every(c => !overlaps(a, c)));
  if (!fits(rects)) return null;

  // deck: centred horizontally, nearest free spot to the middle of the table
  const dw = Math.max(o.deckMin, Math.min(Math.round(0.95 * w), v.youW));
  const { w: dBlockW, h: dBlockH } = deckBlockSize(dw);
  const mid = (top + zone.y) / 2;
  const result = (cx: number, cy: number): TableLayout =>
    ({ cardW: w, youCardW: v.youW, seats, deck: { cx, cy, cardW: dw }, zone, flank: v.flank, fit: "strict" });

  if (!o.deckAnyX) {
    const cands: number[] = [];
    for (let d = Math.ceil(top + dBlockH / 2); d <= bottom - dBlockH / 2; d += 2) cands.push(d);
    cands.sort((a, c) => Math.abs(a - mid) - Math.abs(c - mid));
    for (const d of cands) {
      const deckRect = { x: W / 2 - dBlockW / 2, y: d - dBlockH / 2, w: dBlockW, h: dBlockH };
      if (fits([...rects, deckRect])) return result(W / 2, d);
    }
    return null;
  }

  // D1: any free spot, nearest to the table centre (seats + zone already fit each other).
  // D5: with deckShrink, smaller pile cards (4px steps, down to deckMin) are tried in turn.
  for (let pw = dw; pw >= o.deckMin; pw -= 4) {
    const { w: pBlockW, h: pBlockH } = deckBlockSize(pw);
    for (const [cx, cy] of deckSpots(W, pad, top, bottom, mid, pBlockW, pBlockH)) {
      const deckRect = { x: cx - pBlockW / 2, y: cy - pBlockH / 2, w: pBlockW, h: pBlockH };
      if (inBounds(deckRect) && rects.every(r => !overlaps(r, deckRect)))
        return { ...result(cx, cy), deck: { cx, cy, cardW: pw } };
    }
    if (!o.deckShrink) break;
  }
  return null;
}

export interface LayoutOptions {
  /** Last-resort card floor (D4). Default MIN_CARD; only lower it where cards are not tapped. */
  minCard?: number;
  /** Columns in your hand (2 + one per two penalty cards). Landscape panels widen to fit. */
  ownCols?: number;
  /** Columns in each opponent's hand, in seat order (same rule). Their blocks widen to fit. */
  seatCols?: number[];
}

/** Side column of your panel kept for the label and the Declare button (its "sm" size is 56px). */
export const OWN_SIDE_MIN = 56;

/**
 * Your hand with `cols` columns: card width and gap. Full size (youCardW, 8px gap) when the hand
 * fits in the panel between the label and Declare (landscape panels widen for it); otherwise just
 * small enough to fit (phones, where the panel is already full width), tightening the gap to 4px
 * before going under MIN_CARD. Panel layout: border 4 + two 20px gaps + two side columns.
 */
export function ownCardWidth(r: TableLayout, cols: number): { w: number; gap: number } {
  const c = Math.max(2, Math.round(cols));
  const room = r.zone.w - 4 - 40 - 2 * OWN_SIDE_MIN;
  const at = (gap: number) => Math.min(r.youCardW, Math.floor((room - (c - 1) * gap) / c));
  const w8 = at(8);
  if (w8 >= MIN_CARD) return { w: w8, gap: 8 };
  return { w: Math.max(MIN_CARD, at(4)), gap: 4 };
}

/** Largest w in [floor, v.youW] that places with `o`, or null. Widths at or below `beat` are skipped. */
function bestWidth(n: number, v: View, o: PlaceOpts, floor: number, beat = 0): TableLayout | null {
  for (let w = v.youW; w >= floor && w > beat; w--) {
    const r = tryPlace(n, w, v, o);
    if (r) return r;
  }
  return null;
}

/**
 * D3: your own hand shrinks in 2px steps until the table fits. With `balance` (the low-floor
 * pass) every size of your hand is tried and the one giving the largest opponent cards wins,
 * so one big hand does not squeeze everyone else to the floor.
 */
function relaxedSearch(n: number, v: View, floor: number, balance = false): TableLayout | null {
  const relaxed = (compactRows: boolean): PlaceOpts => ({ deckMin: Math.min(floor, MIN_CARD), deckAnyX: true, compactRows });
  let found: TableLayout | null = null;
  for (let youW = v.youW; youW >= floor; youW -= 2) {
    if (found && youW <= found.cardW) break;
    const vv = { ...v, youW };
    const beat = found ? found.cardW : 0;
    const a = bestWidth(n, vv, relaxed(false), floor, beat);
    const c = bestWidth(n, vv, relaxed(true), floor, a ? a.cardW : beat);
    const best = c ?? a;
    if (best) {
      found = { ...best, fit: "relaxed" };
      if (!balance) return found;
    }
  }
  return found;
}

/**
 * The handoff's own search alone (no local deviations): null where it finds nothing at
 * >= MIN_CARD. Exported so the tests can pin the handoff reference outputs.
 */
export function handoffLayout(W: number, H: number, n: number): TableLayout | null {
  return bestWidth(Math.max(2, Math.round(n)), viewParams(W, H), STRICT, MIN_CARD);
}

/** The handoff search, plus (D5) the phone pass when it gives the opponents bigger cards. */
function strict(n: number, v: View): TableLayout | null {
  const s = bestWidth(n, v, STRICT, MIN_CARD);
  if (!s || v.flank || v.W >= 768) return s;
  let best: TableLayout | null = null;
  for (const compactRows of [false, true]) {
    const o: PlaceOpts = { deckMin: s.deck.cardW, deckAnyX: true, compactRows, deckShrink: true };
    const r = bestWidth(n, v, o, MIN_CARD, Math.max(s.cardW, best?.cardW ?? 0));
    if (r) best = r;
  }
  return best ? { ...best, fit: "phone" } : s;
}

/**
 * D6: opponent cards under TAP px: your hand shrinks (2px steps, never below TAP) until the
 * opponents' cards and the pile card reach TAP, the tap-target size. Null when it cannot.
 */
function tapSearch(n: number, v: View, pile: number): TableLayout | null {
  const deckMin = Math.max(TAP, pile);
  for (let youW = v.youW - 2; youW >= TAP; youW -= 2) {
    const vv = { ...v, youW };
    for (const compactRows of [false, true]) {
      const r = bestWidth(n, vv, { deckMin, deckAnyX: true, compactRows, deckShrink: true }, TAP);
      if (r) return { ...r, fit: "relaxed" };
    }
  }
  return null;
}

/**
 * Any player count (7-8 are best effort: no fit is promised). Opponents with penalty columns
 * (seatCols) get wider blocks; if that cannot fit at all, their blocks stay 2 columns wide and
 * the extra cards squeeze in (the page never scrolls).
 */
export function layoutTableAnyCount(W: number, H: number, n: number, opts: LayoutOptions = {}): TableLayout {
  const wide = (opts.seatCols ?? []).some((c) => c > 2);
  if (!wide) return { ...layoutOnce(W, H, n, { ...opts, seatCols: [] }), seatCols: [] };
  const grown = layoutOnce(W, H, n, opts);
  if (grown.fit !== "overflow") return { ...grown, seatCols: opts.seatCols };
  return { ...layoutOnce(W, H, n, { ...opts, seatCols: [] }), seatCols: [] };
}

function layoutOnce(W: number, H: number, n: number, opts: LayoutOptions): TableLayout {
  const players = Math.max(2, Math.round(n));
  const v = viewParams(W, H, opts.ownCols, opts.seatCols);
  const base = strict(players, v) ?? relaxedSearch(players, v, MIN_CARD);
  if (base) return base.cardW >= TAP ? base : tapSearch(players, v, base.deck.cardW) ?? base;
  const floor = Math.min(MIN_CARD, opts.minCard ?? MIN_CARD);
  if (floor < MIN_CARD) {
    const low = relaxedSearch(players, v, floor, true);
    if (low) return low;
  }
  // Nothing fits: the minimum on a larger virtual table (handoff: H + 400); the caller must cope.
  const loose: PlaceOpts = { deckMin: floor, deckAnyX: true, compactRows: true };
  for (let grow = 400; grow <= 6400; grow *= 2) {
    const r = tryPlace(players, floor, { ...v, W: v.W + grow / 4, H: v.H + grow }, loose);
    if (r) return { ...r, fit: "overflow" };
  }
  const zone = zoneRect(v);
  return {
    cardW: floor, youCardW: v.youW, flank: v.flank, zone, fit: "overflow",
    seats: Array.from({ length: players - 1 }, () => ({ cx: W / 2, cy: v.top })),
    deck: { cx: W / 2, cy: (v.top + zone.y) / 2, cardW: floor },
  };
}

/** n = total players including you (2–6). Opponent cards are capped at your own card size. */
export function layoutTable(W: number, H: number, n: number, opts: LayoutOptions = {}): TableLayout {
  if (n < 2 || n > 6) throw new Error("Declare supports 2–6 players");
  return layoutTableAnyCount(W, H, n, opts);
}

/* Reference results of the handoff search (handoffLayout; opponent card width, px, for n = 2..6;
 * "you" = your card width). layoutTable returns the same except where D5 / D6 enlarge phone
 * cards: 360x740 -> 65 65 49 47 47 (tableLayout.test.ts PHONE_REFERENCE).
 *   390x844   phone:            70 70 54 54 54   you 70
 *   360x740   small phone:      65 65 47 47 43   you 65
 *   820x1180  tablet portrait:  96 96 96 96 90   you 96
 *   1180x820  tablet landscape: 76 90 76 90 76   you 90
 *   1280x720  laptop:           59 79 59 79 59   you 79
 *   1440x900  desktop:          88 99 88 99 88   you 99
 *   1920x1080 large desktop:   117 119 117 119 117 you 119
 * The canvas mockups used fixed "you" sizes (70/88/100), so they differ from these by 1–2px.
 */
