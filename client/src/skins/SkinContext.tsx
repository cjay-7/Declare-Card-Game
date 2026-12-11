import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { DEFAULT_SKIN, SKINS, isSkinId, type CardSkin, type SkinId } from "./index";

const STORAGE_KEY = "declare.skin";

interface SkinContextValue {
  skin: CardSkin;
  setSkin: (id: SkinId) => void;
}

const SkinContext = createContext<SkinContextValue>({
  skin: SKINS[DEFAULT_SKIN],
  setSkin: () => {},
});

/** Skin from ?skin=<id> (which is remembered), else the saved choice, else the default. */
function readInitialSkin(): SkinId {
  try {
    const fromUrl = new URLSearchParams(window.location.search).get("skin");
    if (isSkinId(fromUrl)) {
      localStorage.setItem(STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isSkinId(saved)) return saved;
  } catch {
    // storage blocked: fall through to the default
  }
  return DEFAULT_SKIN;
}

export const SkinProvider: React.FC<{
  children: React.ReactNode;
  /** Fixed starting skin (tests, previews); skips the URL and storage lookup */
  initialSkin?: SkinId;
}> = ({ children, initialSkin }) => {
  const [id, setId] = useState<SkinId>(() => initialSkin ?? readInitialSkin());

  const setSkin = useCallback((next: SkinId) => {
    setId(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // not persisted; still applies for this session
    }
  }, []);

  const value = useMemo(() => ({ skin: SKINS[id], setSkin }), [id, setSkin]);
  return <SkinContext.Provider value={value}>{children}</SkinContext.Provider>;
};

export const useSkin = (): SkinContextValue => useContext(SkinContext);
