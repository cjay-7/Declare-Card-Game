import { useCallback, useSyncExternalStore } from 'react';
import { isMuted, setMuted, subscribeMuted } from './sfx';

/** [muted, setMuted] for UI; re-renders when the mute setting changes. */
export function useSoundMuted(): [boolean, (muted: boolean) => void] {
  const muted = useSyncExternalStore(subscribeMuted, isMuted, () => false);
  const set = useCallback((m: boolean) => setMuted(m), []);
  return [muted, set];
}
