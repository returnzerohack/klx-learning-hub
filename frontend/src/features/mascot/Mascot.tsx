"use client";

import * as React from "react";
import { animate, motion, useAnimationFrame, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import { cn } from "@/lib/utils";
import { useCursor } from "./cursor";

import type { MascotState } from "@/features/assistant/copy";

export type MascotStatus = MascotState;

const LEAN = { stiffness: 140, damping: 15, mass: 0.7 };
const EYES = { stiffness: 260, damping: 22, mass: 0.5 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * "ReturnZero", the KLX learning companion: a soft navy squircle with a glass visor, cyan eyes, an orbit
 * ring and a sprout antenna. All cursor physics run on motion values inside one animation frame
 * loop: transforms and opacity only, no React renders and no layout writes.
 */
export function Mascot({ size, status, className, interactive = true, ...props }: {
  size: number;
  status: MascotStatus;
  className?: string;
  interactive?: boolean;
} & Omit<React.ComponentProps<"button">, "children">) {
  const reduce = useReducedMotion();
  const cursor = useCursor();
  const anchor = React.useRef<HTMLSpanElement | null>(null);
  const rect = React.useRef({ cx: 0, cy: 0, at: -1 });
  const phase = React.useRef(0);

  // Raw targets written every frame; springs give the weight and overshoot.
  const leanX = useMotionValue(0);
  const leanY = useMotionValue(0);
  const tilt = useMotionValue(0);
  const eyeX = useMotionValue(0);
  const eyeY = useMotionValue(0);
  const near = useMotionValue(0);
  const bob = useMotionValue(0);
  const sx = useSpring(leanX, LEAN);
  const sy = useSpring(leanY, LEAN);
  const rot = useSpring(tilt, LEAN);
  const ex = useSpring(eyeX, EYES);
  const ey = useSpring(eyeY, EYES);
  const glow = useSpring(near, { stiffness: 90, damping: 20 });
  const haloOpacity = useTransform(glow, [0, 1], [0.28, 0.95]);
  const haloScale = useTransform(glow, [0, 1], [0.92, 1.08]);
  const coreOpacity = useTransform(glow, [0, 1], [0.55, 1]);
  const antennaY = useTransform(bob, (v) => v * 0.6);
  const blink = useMotionValue(1);

  const thinking = status === "thinking";
  const gid = React.useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = (n: string) => `rz-${gid}-${n}`;

  useAnimationFrame((t, dt) => {
    // Measure the untransformed anchor a few times a second; cheap, and it follows docking moves.
    if (t - rect.current.at > 250 && anchor.current) {
      const r = anchor.current.getBoundingClientRect();
      rect.current = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, at: t };
    }
    const active = interactive && cursor.seen.get() > 0;
    const dx = cursor.x.get() - rect.current.cx;
    const dy = cursor.y.get() - rect.current.cy;
    const dist = Math.hypot(dx, dy) || 1;
    const reach = size * 2.4 + 180;
    const p = active ? clamp(1 - dist / reach, 0, 1) : 0;
    const e = p * p * (3 - 2 * p); // smoothstep: gentle at the edge, strong up close

    if (reduce) {
      leanX.set(0); leanY.set(0); tilt.set(0); bob.set(0);
    } else {
      const pull = size * 0.13 * e;
      leanX.set((dx / dist) * pull);
      leanY.set((dy / dist) * pull);
      tilt.set(clamp(dx / reach, -1, 1) * 9 * e);
      // Idle float: faster and livelier as the cursor nears, quick when thinking.
      const speed = 0.35 + e * 0.55 + (thinking ? 0.9 : 0);
      phase.current += (dt / 1000) * speed * Math.PI * 2;
      bob.set(Math.sin(phase.current) * size * (0.028 + e * 0.012));
    }

    // Eyes follow the cursor anywhere on screen; range grows with proximity.
    const look = active ? clamp(dist / (size * 0.7), 0, 1) : 0;
    const range = size * (0.035 + 0.02 * e);
    eyeX.set(thinking ? Math.sin(t / 260) * range * 0.8 : (dx / dist) * look * range);
    eyeY.set(thinking ? -range * 0.5 : (dy / dist) * look * range * 0.8);
    near.set(thinking ? 0.75 + Math.sin(t / 220) * 0.25 : e);
  });

  // Natural blinking at irregular intervals.
  React.useEffect(() => {
    if (reduce) return;
    let timer: ReturnType<typeof setTimeout>;
    const loop = () => {
      timer = setTimeout(() => {
        animate(blink, [1, 0.08, 1], { duration: 0.2, ease: "easeInOut" });
        loop();
      }, 2400 + Math.random() * 3600);
    };
    loop();
    return () => clearTimeout(timer);
  }, [blink, reduce]);

  const happy = status === "happy";
  const error = status === "error";
  const listening = status === "listening";
  const eyeFill = error ? "#ffd38a" : "#9ff6fd";

  return (
    <button
      type="button"
      className={cn("group relative grid shrink-0 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-4 focus-visible:ring-teal-700/30", className)}
      style={{ width: size, height: size }}
      {...props}
    >
      <span ref={anchor} className="pointer-events-none absolute inset-0" aria-hidden />
      <motion.span className="pointer-events-none absolute inset-0 will-change-transform" style={{ x: sx, y: sy, rotate: rot }} aria-hidden>
        <motion.span className="absolute inset-0 block" style={{ y: bob }}>
          <svg viewBox="0 0 200 200" width={size} height={size} className="overflow-visible">
            <defs>
              <radialGradient id={id("halo")} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#16b8c5" stopOpacity="0.55" />
                <stop offset="55%" stopColor="#16b8c5" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#16b8c5" stopOpacity="0" />
              </radialGradient>
              <radialGradient id={id("body")} cx="38%" cy="30%" r="80%">
                <stop offset="0%" stopColor="#2b5a76" />
                <stop offset="55%" stopColor="#173447" />
                <stop offset="100%" stopColor="#0c2131" />
              </radialGradient>
              <linearGradient id={id("rim")} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#5fe3ee" />
                <stop offset="100%" stopColor="#007582" />
              </linearGradient>
              <linearGradient id={id("visor")} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.04" />
              </linearGradient>
            </defs>

            {/* proximity halo */}
            <motion.circle cx="100" cy="100" r="100" fill={`url(#${id("halo")})`} style={{ opacity: haloOpacity, scale: haloScale }} />

            {/* orbit ring, behind the body */}
            <g transform="rotate(-16 100 100)">
              <motion.ellipse
                cx="100" cy="100" rx="92" ry="28" fill="none" stroke="#16b8c5" strokeOpacity="0.45" strokeWidth="1.6"
                strokeDasharray="3 9" strokeLinecap="round"
                animate={reduce ? undefined : { strokeDashoffset: [0, -120] }}
                transition={{ duration: thinking ? 1.4 : 9, ease: "linear", repeat: Infinity }}
              />
            </g>

            {/* antenna sprout */}
            <motion.g style={{ y: antennaY }}>
              <path d="M100 34 C 100 22, 106 14, 116 12" fill="none" stroke="#5fe3ee" strokeWidth="3" strokeLinecap="round" />
              <motion.circle
                cx="117" cy="12" r="5.5" fill={thinking ? "#f59e0b" : "#16b8c5"} stroke="#e8fbfc" strokeWidth="1.5"
                animate={thinking && !reduce ? { scale: [1, 1.35, 1] } : { scale: 1 }}
                transition={{ duration: 0.9, repeat: thinking ? Infinity : 0 }}
              />
            </motion.g>

            {/* body */}
            <path d="M100 32 C 152 32 168 52 168 100 C 168 150 148 170 100 170 C 52 170 32 150 32 100 C 32 52 48 32 100 32 Z" fill={`url(#${id("body")})`} />
            <path d="M100 32 C 152 32 168 52 168 100 C 168 150 148 170 100 170 C 52 170 32 150 32 100 C 32 52 48 32 100 32 Z" fill="none" stroke={`url(#${id("rim")})`} strokeWidth="2.5" strokeOpacity="0.9" />
            <ellipse cx="70" cy="56" rx="20" ry="8" fill="#ffffff" opacity="0.12" transform="rotate(-28 70 56)" />

            {/* front of the orbit ring passes over the body */}
            <g transform="rotate(-16 100 100)">
              <path d="M8 100 A 92 28 0 0 0 192 100" fill="none" stroke="#16b8c5" strokeOpacity="0.28" strokeWidth="1.6" />
            </g>

            {/* glass visor */}
            <rect x="52" y="72" width="96" height="54" rx="27" fill={`url(#${id("visor")})`} stroke="#ffffff" strokeOpacity={listening ? 0.38 : 0.16} strokeWidth="1.2" />

            {/* eyes */}
            <motion.g style={{ x: ex, y: ey }}>
              {happy ? (
                <g fill="none" stroke={eyeFill} strokeWidth="5" strokeLinecap="round">
                  <path d="M74 103 Q 82 91 90 103" />
                  <path d="M110 103 Q 118 91 126 103" />
                </g>
              ) : (
                <motion.g animate={{ scaleY: thinking ? 0.55 : listening ? 1.12 : 1 }} transition={{ type: "spring", stiffness: 300, damping: 20 }}>
                  <motion.g style={{ scaleY: blink }}>
                    <rect x="75" y="88" width="13" height="22" rx="6.5" fill={eyeFill} />
                    <rect x="112" y="88" width="13" height="22" rx="6.5" fill={eyeFill} />
                    <circle cx="84" cy="93" r="2.2" fill="#ffffff" opacity="0.85" />
                    <circle cx="121" cy="93" r="2.2" fill="#ffffff" opacity="0.85" />
                  </motion.g>
                </motion.g>
              )}
            </motion.g>

            {/* status core */}
            <motion.circle cx="100" cy="146" r="4" fill={error ? "#f59e0b" : "#5fe3ee"} style={{ opacity: coreOpacity }} />
          </svg>
        </motion.span>
      </motion.span>
    </button>
  );
}
