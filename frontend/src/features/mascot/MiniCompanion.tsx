"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { ArrowLeft, ArrowRight, ArrowUp, Maximize2, X } from "lucide-react";
import { toast } from "sonner";
import { useShell } from "@/layouts/AppShell";
import { cn } from "@/lib/utils";
import { useAssistant } from "@/features/assistant/AssistantProvider";
import { AttachButton, AttachmentChip } from "@/features/assistant/Attach";
import { MASCOT_COPY as M } from "@/features/assistant/copy";
import { useUiMode } from "@/features/ui-mode/UiModeProvider";
import { CursorProvider } from "./cursor";
import { Mascot, type MascotStatus } from "./Mascot";
import { ScreensList } from "./ScreensList";
import { matchScreen } from "./screens";

const SPRING = { type: "spring", stiffness: 340, damping: 30 } as const;

/**
 * The companion, shrunk to the bottom-left corner while the user works on a screen (companion mode).
 * Click it for shortcuts: go back, jump to any screen, ask a question (which reopens the full
 * companion with the answer), or bring the companion back.
 */
export function MiniCompanion({ left }: { left: number }) {
  const { mode, away, setAway } = useUiMode();
  const show = mode === "mascot" && away;
  return (
    <AnimatePresence>
      {show && (
        <MotionConfig reducedMotion="user">
          <CursorProvider>
            <MiniInner key="mini" left={left} onExpand={(from) => setAway(false, from)} />
          </CursorProvider>
        </MotionConfig>
      )}
    </AnimatePresence>
  );
}

function MiniInner({ left, onExpand }: { left: number; onExpand: (from: { x: number; y: number }) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user } = useShell();
  const chat = useAssistant();
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState("");
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const mascotRef = React.useRef<HTMLDivElement | null>(null);

  const origin = () => {
    const r = mascotRef.current?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: left + 32, y: window.innerHeight - 40 };
  };

  // Close on navigation, outside click and Escape.
  React.useEffect(() => setOpen(false), [pathname]);
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey); };
  }, [open]);

  const go = (href: string) => {
    setOpen(false);
    if (href !== pathname) router.push(href);
  };

  const ask = () => {
    const q = text.trim();
    if (!q && !chat.attachment) return;
    const screen = q && !chat.attachment ? matchScreen(q, user.role) : null;
    if (screen) {
      setText("");
      toast(M.screens.opening(screen.label));
      go(screen.href);
      return;
    }
    setText("");
    void chat.send(q);
    onExpand(origin()); // the answer shows in the full companion
  };

  const status: MascotStatus = chat.pending ? "thinking" : open ? "listening" : "idle";

  return (
    <motion.div
      ref={rootRef}
      className="fixed bottom-4 z-40 flex flex-col items-start gap-2"
      style={{ left }}
      initial={{ opacity: 0, scale: 0.4, y: 20 }}
      animate={{ opacity: 1, scale: 1, y: 0, transition: { ...SPRING, delay: 0.25 } }}
      exit={{ opacity: 0, scale: 0.4, y: 20, transition: { duration: 0.15 } }}
    >
      <AnimatePresence>
        {open && (
          <motion.div
            key="pop"
            role="dialog"
            aria-label={M.mini.title}
            className="flex max-h-[min(34rem,calc(100dvh-7rem))] w-[min(22rem,calc(100vw-2rem))] origin-bottom-left flex-col rounded-[22px] border border-white/80 bg-white/80 p-3 shadow-[0_20px_60px_rgb(23_52_71/0.22)] backdrop-blur-2xl"
            initial={{ opacity: 0, scale: 0.85, y: 12 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.85, y: 12 }}
            transition={SPRING}
          >
            <div className="mb-2 flex items-center gap-1">
              <p className="flex-1 pl-1 text-sm font-semibold">{M.mini.title}</p>
              <IconBtn label={M.mini.back} onClick={() => { setOpen(false); router.back(); }}><ArrowLeft /></IconBtn>
              <IconBtn label={M.mini.expand} onClick={() => onExpand(origin())}><Maximize2 /></IconBtn>
              <IconBtn label={M.mini.close} onClick={() => setOpen(false)}><X /></IconBtn>
            </div>

            <form className="mb-2 rounded-2xl border border-white bg-white/90 p-1.5 focus-within:ring-2 focus-within:ring-teal-700/15"
              onSubmit={(e) => { e.preventDefault(); ask(); }}>
              {chat.attachment && (
                <div className="px-1 pb-1"><AttachmentChip name={chat.attachment.name} size={chat.attachment.size} onRemove={() => chat.setAttachment(null)} /></div>
              )}
              <div className="flex items-center gap-1">
                <AttachButton onFile={chat.setAttachment} className="size-8" />
                <input autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label={M.mini.ask} placeholder={M.mini.ask}
                  className="h-8 min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-ink-3" />
                <button type="submit" aria-label={M.mini.ask} disabled={(!text.trim() && !chat.attachment) || !!chat.pending}
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-navy text-white transition-opacity hover:bg-teal-700 disabled:opacity-40">
                  <ArrowUp className="size-3.5" aria-hidden />
                </button>
              </div>
            </form>

            {chat.active && chat.active.messages.length > 0 && (
              <button type="button" onClick={() => onExpand(origin())}
                className="mb-2 flex items-center gap-2 rounded-xl bg-teal-50 px-2.5 py-1.5 text-left text-2xs text-teal-800 hover:bg-teal-100">
                <span className="shrink-0">{M.mini.continueChat}</span>
                <span className="min-w-0 flex-1 truncate font-medium">{chat.active.title}</span>
                <ArrowRight className="size-3.5 shrink-0" aria-hidden />
              </button>
            )}

            <ScreensList role={user.role} onGo={go} compact />
          </motion.div>
        )}
      </AnimatePresence>

      <div ref={mascotRef} className="relative">
        <Mascot size={60} status={status} aria-label={M.mini.label} aria-expanded={open} onClick={() => setOpen((o) => !o)}
          onDoubleClick={() => onExpand(origin())} />
        {!open && (
          <span className={cn("pointer-events-none absolute -right-1 -top-1 size-3 rounded-full ring-2 ring-white",
            chat.pending ? "animate-pulse bg-warn" : "bg-ok")} aria-hidden />
        )}
      </div>
    </motion.div>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label}
      className="grid size-8 place-items-center rounded-full text-ink-2 transition-colors hover:bg-white hover:text-ink [&_svg]:size-4">
      {children}
    </button>
  );
}
