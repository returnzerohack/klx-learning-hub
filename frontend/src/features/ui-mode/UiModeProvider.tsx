"use client";

import * as React from "react";

export type UiMode = "classic" | "mascot";

const KEY = "klx.ui.mode";
const AWAY_KEY = "klx.ui.away";

interface UiModeCtx {
  mode: UiMode;
  /** Screen point the switch came from, so the new mode can reveal from it. */
  origin: { x: number; y: number };
  setMode: (mode: UiMode, from?: { x: number; y: number }) => void;
  /**
   * Companion mode only: true while the user works on a screen. The companion then shrinks to a
   * small mascot in the bottom-left corner instead of covering the page.
   */
  away: boolean;
  setAway: (away: boolean, from?: { x: number; y: number }) => void;
}

const Ctx = React.createContext<UiModeCtx | null>(null);

export function useUiMode(): UiModeCtx {
  const c = React.useContext(Ctx);
  if (!c) throw new Error("useUiMode must be used inside UiModeProvider");
  return c;
}

/** Reads the saved mode synchronously, so a reload in mascot mode does not flash the classic layout.
 *  With nothing saved, the companion (chat) interface is the default. */
function readMode(): UiMode {
  try {
    return window.localStorage.getItem(KEY) === "classic" ? "classic" : "mascot";
  } catch {
    return "mascot";
  }
}

/** Called on every successful sign-in: start in the companion (chat) interface with the sidebar collapsed.
 *  The user can still switch during the session; the next sign-in resets to this default. */
export function resetUiForLogin() {
  try {
    window.localStorage.setItem(KEY, "mascot");
    window.localStorage.setItem(AWAY_KEY, "0");
    window.localStorage.setItem("klx.sidebar.collapsed", "true");
  } catch {
    /* storage unavailable: the in-memory defaults already match */
  }
}

export function UiModeProvider({ children }: { children: React.ReactNode }) {
  // Only rendered once the shell has a session (client side), so localStorage is available here.
  const [mode, setModeState] = React.useState<UiMode>(readMode);
  const [origin, setOrigin] = React.useState({ x: 0, y: 0 });
  const [away, setAwayState] = React.useState<boolean>(() => {
    try { return window.localStorage.getItem(AWAY_KEY) === "1"; } catch { return false; }
  });

  const setAway = React.useCallback((next: boolean, from?: { x: number; y: number }) => {
    if (from) setOrigin(from);
    setAwayState(next);
    try { window.localStorage.setItem(AWAY_KEY, next ? "1" : "0"); } catch { /* memory only */ }
  }, []);

  const setMode = React.useCallback((next: UiMode, from?: { x: number; y: number }) => {
    setOrigin(from || { x: window.innerWidth - 96, y: 28 });
    setModeState(next);
    setAwayState(false);
    try {
      window.localStorage.setItem(AWAY_KEY, "0");
      window.localStorage.setItem(KEY, next);
    } catch {
      /* storage unavailable: keep in memory */
    }
  }, []);

  React.useEffect(() => {
    document.documentElement.dataset.uiMode = mode === "mascot" && away ? "mascot-away" : mode;
  }, [mode, away]);

  return <Ctx.Provider value={{ mode, origin, setMode, away, setAway }}>{children}</Ctx.Provider>;
}
