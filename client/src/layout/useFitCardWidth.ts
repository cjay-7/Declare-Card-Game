import { useEffect, useRef, useState, type RefObject } from "react";
import { CARD_FLOOR, fitCardWidth, type FitInput } from "./fitCardWidth";

export type FitParams = Omit<FitInput, "boxW" | "boxH">;

export interface ContentBox {
  w: number;
  h: number;
}

export interface FitCardWidthState {
  width: number;
  belowFloor: boolean;
  /** The content box behind the current width; null before the first measurement. */
  box: ContentBox | null;
}

const INITIAL: FitCardWidthState = { width: CARD_FLOOR, belowFloor: false, box: null };

function px(value: string): number {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * The element's content box: clientWidth/clientHeight (padding box, no
 * borders or scrollbars) minus computed padding. When the client size is
 * zero (no layout engine, as in happy-dom) the bounding rect is used instead.
 */
export function measureContentBox(el: HTMLElement): ContentBox {
  const cs = getComputedStyle(el);
  const padX = px(cs.paddingLeft) + px(cs.paddingRight);
  const padY = px(cs.paddingTop) + px(cs.paddingBottom);
  let w = el.clientWidth;
  let h = el.clientHeight;
  if (w === 0 && h === 0) {
    const rect = el.getBoundingClientRect();
    w = rect.width;
    h = rect.height;
  }
  return { w: Math.max(0, w - padX), h: Math.max(0, h - padY) };
}

function schedule(cb: () => void): () => void {
  if (typeof globalThis.requestAnimationFrame === "function") {
    const id = globalThis.requestAnimationFrame(cb);
    return () => globalThis.cancelAnimationFrame?.(id);
  }
  const id = setTimeout(cb, 16);
  return () => clearTimeout(id);
}

/**
 * Measures `ref`'s content box and solves the largest card width that fits
 * `params`. Updates are coalesced into one animation frame, and state only
 * changes when the integer width (or belowFloor) changes, so a layout that
 * depends on the width cannot start a ResizeObserver loop.
 */
export function useFitCardWidth(
  ref: RefObject<HTMLElement | null>,
  params: FitParams,
  deps: unknown[] = []
): FitCardWidthState {
  const [state, setState] = useState<FitCardWidthState>(INITIAL);
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const boxRef = useRef<ContentBox | null>(null);
  const lastRef = useRef<FitCardWidthState>(INITIAL);

  const apply = (box: ContentBox) => {
    boxRef.current = box;
    const { width, belowFloor } = fitCardWidth({
      ...paramsRef.current,
      boxW: box.w,
      boxH: box.h,
    });
    const prev = lastRef.current;
    // Skip setState entirely (not just return prev) so React does not re-run
    // the component when the integer width is unchanged.
    if (prev.box !== null && prev.width === width && prev.belowFloor === belowFloor) {
      return;
    }
    const next = { width, belowFloor, box };
    lastRef.current = next;
    setState(next);
  };
  const applyRef = useRef(apply);
  applyRef.current = apply;

  // Observe the element (re-subscribe when the caller's deps change).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let cancel: (() => void) | null = null;
    const request = () => {
      if (cancel) return;
      cancel = schedule(() => {
        cancel = null;
        applyRef.current(measureContentBox(el));
      });
    };

    request();

    if (typeof ResizeObserver === "function") {
      const ro = new ResizeObserver(request);
      ro.observe(el);
      return () => {
        ro.disconnect();
        cancel?.();
      };
    }

    window.addEventListener("resize", request);
    return () => {
      window.removeEventListener("resize", request);
      cancel?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller-supplied deps
  }, [ref, ...deps]);

  // Re-solve from the last measured box when the content parameters change.
  const { cols, rows, gapRatio, fixedW, fixedH, aspect } = params;
  useEffect(() => {
    if (boxRef.current) applyRef.current(boxRef.current);
  }, [cols, rows, gapRatio, fixedW, fixedH, aspect]);

  return state;
}
