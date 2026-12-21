// client/src/motion/presets.ts
// The two card-motion feels Jay picks between in the Motion Lab.
import type { MotionPreset, PresetSpec } from "./types";

export const PRESETS: Record<MotionPreset, PresetSpec> = {
  quick: { durationMs: 350, arcPx: 24, flipMs: 240, tiltDeg: 0, overshoot: 0 },
  showy: { durationMs: 700, arcPx: 60, flipMs: 420, tiltDeg: 8, overshoot: 0.04 },
};

export const DEFAULT_PRESET: MotionPreset = "quick";
