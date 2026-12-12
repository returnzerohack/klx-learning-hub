"use client";

import { motion, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useCursor } from "./cursor";

/**
 * Soft brand-tinted light fields that drift a little against the cursor (parallax).
 * Radial gradients instead of blur filters keep it to compositor-only transforms.
 */
export function AmbientBackground() {
  const reduce = useReducedMotion();
  const { x, y } = useCursor();
  const sx = useSpring(x, { stiffness: 30, damping: 20, mass: 1.2 });
  const sy = useSpring(y, { stiffness: 30, damping: 20, mass: 1.2 });
  // Offsets relative to the viewport centre, clamped so a far-off pointer does not fling the fields.
  const nx = useTransform(sx, (v) => (typeof window === "undefined" || v < -1000 ? 0 : (v / window.innerWidth - 0.5) * 2));
  const ny = useTransform(sy, (v) => (typeof window === "undefined" || v < -1000 ? 0 : (v / window.innerHeight - 0.5) * 2));
  const ax = useTransform(nx, (v) => (reduce ? 0 : v * 40));
  const ay = useTransform(ny, (v) => (reduce ? 0 : v * 30));
  const bx = useTransform(nx, (v) => (reduce ? 0 : v * -56));
  const by = useTransform(ny, (v) => (reduce ? 0 : v * -36));
  const cx = useTransform(nx, (v) => (reduce ? 0 : v * 24));
  const cy = useTransform(ny, (v) => (reduce ? 0 : v * -48));

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <div className="absolute inset-0 bg-[linear-gradient(160deg,#f7fbfc_0%,#eef5f8_45%,#f6f8fb_100%)]" />
      <motion.div
        className="absolute -left-[12%] -top-[18%] size-[62vmax] rounded-full bg-[radial-gradient(closest-side,rgb(22_184_197/0.20),transparent)] will-change-transform"
        style={{ x: ax, y: ay }}
      />
      <motion.div
        className="absolute -bottom-[26%] -right-[14%] size-[70vmax] rounded-full bg-[radial-gradient(closest-side,rgb(23_52_71/0.13),transparent)] will-change-transform"
        style={{ x: bx, y: by }}
      />
      <motion.div
        className="absolute left-[38%] top-[30%] size-[38vmax] rounded-full bg-[radial-gradient(closest-side,rgb(0_138_152/0.12),transparent)] will-change-transform"
        style={{ x: cx, y: cy }}
      />
      {/* faint dot grid that fades toward the edges */}
      <div className="absolute inset-0 bg-[radial-gradient(rgb(23_52_71/0.07)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]" />
    </div>
  );
}
