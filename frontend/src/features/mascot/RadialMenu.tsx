"use client";

import { motion, useReducedMotion } from "motion/react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface OrbitItem {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  accent?: boolean;
}

/**
 * Quick actions that bloom out around the mascot on a ring. Items spring from the centre with a
 * staggered entrance and fold back in reverse order. Positions are transforms only.
 * Items spread over an arc (degrees, 0 = right, clockwise); the default leaves the bottom free for the composer.
 */
export function RadialMenu({ items, open, radius, start = 150, sweep = 240 }: { items: OrbitItem[]; open: boolean; radius: number; start?: number; sweep?: number }) {
  const reduce = useReducedMotion();
  const n = items.length;
  return (
    <ul className="pointer-events-none absolute inset-0" aria-label="Quick actions" aria-hidden={!open}>
      {items.map((item, i) => {
        const a = ((start + (n > 1 ? (sweep / (n - 1)) * i : 0)) * Math.PI) / 180;
        const x = Math.cos(a) * radius;
        const y = Math.sin(a) * radius;
        const Icon = item.icon;
        // Labels sit outside the ring, on the side the item is on.
        const below = Math.sin(a) > 0.35;
        const above = Math.sin(a) < -0.35;
        return (
          <li key={item.key} className="absolute left-1/2 top-1/2 size-0">
            <motion.button
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={item.onSelect}
              aria-label={item.label}
              className={cn(
                "group/item absolute -left-6 -top-6 grid size-12 place-items-center rounded-full border shadow-[0_6px_24px_rgb(23_52_71/0.14)] backdrop-blur-xl outline-none transition-colors focus-visible:ring-4 focus-visible:ring-teal-700/30",
                item.accent ? "border-teal-700/30 bg-teal-700 text-white hover:bg-teal-800" : "border-white/80 bg-white/70 text-ink hover:bg-white",
                open ? "pointer-events-auto" : "pointer-events-none",
              )}
              initial={false}
              animate={open ? { x, y, scale: 1, opacity: 1 } : { x: 0, y: 0, scale: 0.3, opacity: 0 }}
              transition={reduce ? { duration: 0 } : {
                type: "spring",
                stiffness: open ? 420 : 500,
                damping: open ? 24 : 34,
                mass: 0.7,
                delay: open ? i * 0.035 : (n - 1 - i) * 0.02,
              }}
              whileHover={{ scale: 1.12 }}
              whileTap={{ scale: 0.92 }}
            >
              <Icon className="size-[18px]" aria-hidden />
              <span
                className={cn(
                  "pointer-events-none absolute whitespace-nowrap rounded-full bg-navy px-2.5 py-1 text-2xs font-medium text-white opacity-0 shadow-[var(--shadow-pop)] transition-[opacity,transform] duration-150 group-hover/item:opacity-100 group-focus-visible/item:opacity-100",
                  below ? "top-full mt-2 translate-y-[-2px] group-hover/item:translate-y-0" : above ? "bottom-full mb-2 translate-y-[2px] group-hover/item:translate-y-0" : x > 0 ? "left-full ml-2" : "right-full mr-2",
                )}
              >
                {item.label}
              </span>
            </motion.button>
          </li>
        );
      })}
    </ul>
  );
}
