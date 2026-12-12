"use client";

import * as React from "react";
import { useMotionValue, type MotionValue } from "motion/react";

interface Cursor {
  x: MotionValue<number>;
  y: MotionValue<number>;
  /** 0 until the pointer has moved, so nothing leans toward the top-left corner on load. */
  seen: MotionValue<number>;
}

const Ctx = React.createContext<Cursor | null>(null);

/**
 * One global pointer listener, exposed as motion values. Consumers read them in animation frames,
 * so cursor movement never re-renders React.
 */
export function CursorProvider({ children }: { children: React.ReactNode }) {
  const x = useMotionValue(-9999);
  const y = useMotionValue(-9999);
  const seen = useMotionValue(0);
  React.useEffect(() => {
    const on = (e: PointerEvent) => {
      x.set(e.clientX);
      y.set(e.clientY);
      if (!seen.get()) seen.set(1);
    };
    const leave = () => seen.set(0);
    window.addEventListener("pointermove", on, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      window.removeEventListener("pointermove", on);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, [x, y, seen]);
  const value = React.useMemo(() => ({ x, y, seen }), [x, y, seen]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCursor(): Cursor {
  const c = React.useContext(Ctx);
  if (!c) throw new Error("useCursor must be used inside CursorProvider");
  return c;
}
