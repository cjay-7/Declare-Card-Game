// client/src/motion/motionSetting.ts
// The player's card-motion preset ("Card motion: Quick/Showy" in the table menu), saved in
// localStorage. Quick is the default.
import { useCallback, useSyncExternalStore } from "react";
import { DEFAULT_PRESET } from "./presets";
import type { MotionPreset } from "./types";

export const MOTION_STORAGE_KEY = "declare.motion";

const listeners = new Set<() => void>();

export function getMotionPreset(): MotionPreset {
  try {
    const v = localStorage.getItem(MOTION_STORAGE_KEY);
    return v === "quick" || v === "showy" ? v : DEFAULT_PRESET;
  } catch {
    return DEFAULT_PRESET;
  }
}

export function setMotionPreset(preset: MotionPreset): void {
  try {
    localStorage.setItem(MOTION_STORAGE_KEY, preset);
  } catch {
    /* storage unavailable: still notify */
  }
  for (const l of [...listeners]) l();
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** [preset, setPreset] for UI; re-renders when the setting changes. */
export function useMotionPreset(): [MotionPreset, (p: MotionPreset) => void] {
  const preset = useSyncExternalStore(subscribe, getMotionPreset, () => DEFAULT_PRESET);
  const set = useCallback((p: MotionPreset) => setMotionPreset(p), []);
  return [preset, set];
}
