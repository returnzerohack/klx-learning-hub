"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, LayoutGroup, motion, MotionConfig, type Variants } from "motion/react";
import {
  ArrowRight, Compass, History, LayoutDashboard, Lightbulb, MessageSquarePlus, Minimize2, Radar, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";
import { useShell } from "@/layouts/AppShell";
import { navFor } from "@/layouts/nav";
import { useMediaQuery } from "@/hooks/use-api";
import { cn } from "@/lib/utils";
import { useAssistant } from "@/features/assistant/AssistantProvider";
import { AssistantMessage, Running, UserBubble } from "@/features/assistant/AssistantWorkspace";
import { groupByDay } from "@/features/assistant/store";
import { ASSISTANT_COPY, MASCOT_COPY as M, MASCOT_NAME } from "@/features/assistant/copy";
import { ModeSwitch } from "@/features/ui-mode/ModeSwitch";
import { useUiMode } from "@/features/ui-mode/UiModeProvider";
import { AmbientBackground } from "./AmbientBackground";
import { CursorProvider } from "./cursor";
import { Mascot, type MascotStatus } from "./Mascot";
import { MascotComposer } from "./MascotComposer";
import { RadialMenu, type OrbitItem } from "./RadialMenu";
import { ScreensList } from "./ScreensList";
import { matchScreen } from "./screens";

const SPRING = { type: "spring", stiffness: 260, damping: 30, mass: 0.9 } as const;
const STATUS_TEXT: Record<MascotStatus, string> = M.status;

type Origin = { x: number; y: number };
const reveal: Variants = {
  hidden: (o: Origin) => ({ clipPath: `circle(0px at ${o.x}px ${o.y}px)` }),
  shown: (o: Origin) => ({ clipPath: `circle(150vmax at ${o.x}px ${o.y}px)`, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] as const } }),
  gone: (o: Origin) => ({ clipPath: `circle(0px at ${o.x}px ${o.y}px)`, transition: { duration: 0.42, ease: [0.55, 0, 0.75, 0.2] as const } }),
};

/** Full-screen layer for the companion mode. Rendered by the app shell above the (inert) classic layout. */
export function MascotLayer() {
  const { mode, origin, away } = useUiMode();
  return (
    <AnimatePresence initial={false} custom={origin}>
      {mode === "mascot" && !away && (
        <motion.div
          key="mascot-layer"
          custom={origin}
          variants={reveal}
          initial="hidden"
          animate="shown"
          exit="gone"
          className="fixed inset-0 z-40 overflow-hidden"
        >
          <MotionConfig reducedMotion="user">
            <CursorProvider>
              <MascotMode />
            </CursorProvider>
          </MotionConfig>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function MascotMode() {
  const router = useRouter();
  const { user, miniOrigin } = useShell();
  const { setAway } = useUiMode();
  const chat = useAssistant({ roster: true });
  const { active, pending, draft, setDraft, send: sendRaw, lastAnswer } = chat;
  const small = !useMediaQuery("(min-width: 640px)");

  const [view, setView] = React.useState<"stage" | "chat">(active?.messages.length ? "chat" : "stage");
  const [composerOpen, setComposerOpen] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [panel, setPanel] = React.useState<null | "history" | "prompts" | "screens">(null);
  const [focused, setFocused] = React.useState(false);
  const [reaction, setReaction] = React.useState<null | "happy" | "error">(null);
  const [selected, setSelected] = React.useState<string | null>(null);
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const endRef = React.useRef<HTMLDivElement | null>(null);
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Lock page scroll while the layer is up.
  React.useEffect(() => {
    const el = document.documentElement;
    const prev = el.style.overflow;
    el.style.overflow = "hidden";
    return () => { el.style.overflow = prev; };
  }, []);

  // A question in flight docks the mascot and opens the thread.
  React.useEffect(() => {
    if (pending) setView("chat");
  }, [pending]);

  // A brief expression after each answer.
  React.useEffect(() => {
    if (!lastAnswer || Date.now() - lastAnswer.at > 2000) return;
    setReaction(lastAnswer.error ? "error" : "happy");
    if (!lastAnswer.error) setSelected(lastAnswer.id);
    const t = setTimeout(() => setReaction(null), 1800);
    return () => clearTimeout(t);
  }, [lastAnswer]);

  React.useEffect(() => {
    if (view === "chat") endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [view, active?.messages.length, pending]);

  const focusInput = React.useCallback(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => inputRef.current?.focus()));
  }, []);

  const summon = () => {
    setMenuOpen(false);
    setComposerOpen(true);
    focusInput();
  };

  const minimize = () => {
    setView("stage");
    setComposerOpen(false);
    setPanel(null);
  };

  const startNew = () => {
    chat.newChat();
    setPanel(null);
    setView("stage");
    summon();
  };

  const openConversation = (id: string) => {
    chat.setActiveId(id);
    setSelected(null);
    setPanel(null);
    setView("chat");
  };

  // Opening a screen shrinks the companion into the corner; it stays reachable from there.
  const goTo = (href: string) => {
    setPanel(null);
    setMenuOpen(false);
    setAway(true, miniOrigin());
    router.push(href);
  };

  // "open compliance", "go to approvals"… navigate straight away instead of asking the agents.
  const send = (text: string) => {
    const screen = !chat.attachment ? matchScreen(text, user.role) : null;
    if (screen) {
      setDraft("");
      toast(M.screens.opening(screen.label));
      goTo(screen.href);
      return Promise.resolve();
    }
    return sendRaw(text);
  };

  const status: MascotStatus = pending ? "thinking" : reaction ?? (focused || draft.trim() ? "listening" : "idle");

  const allowed = new Set(navFor(user.role).flatMap((g) => g.items.map((i) => i.href)));
  const orbit: OrbitItem[] = [
    { key: "new", label: M.actions.newChat, icon: MessageSquarePlus, onSelect: startNew, accent: true },
    { key: "history", label: M.actions.history, icon: History, onSelect: () => { setMenuOpen(false); setPanel("history"); } },
    { key: "prompts", label: M.actions.prompts, icon: Lightbulb, onSelect: () => { setMenuOpen(false); setPanel("prompts"); } },
    allowed.has("/dashboard")
      ? { key: "dash", label: M.actions.dashboard, icon: LayoutDashboard, onSelect: () => goTo("/dashboard") }
      : { key: "dash", label: M.actions.approvals, icon: LayoutDashboard, onSelect: () => goTo("/requests") },
    ...(allowed.has("/compliance") ? [{ key: "compliance", label: M.actions.compliance, icon: Radar, onSelect: () => goTo("/compliance") }] : []),
    { key: "screens", label: M.screens.open, icon: Compass, onSelect: () => { setMenuOpen(false); setPanel("screens"); } },
  ];

  // Escape unwinds one layer at a time.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (panel) setPanel(null);
      else if (menuOpen) setMenuOpen(false);
      else if (view === "chat" && !focused) minimize();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel, menuOpen, view, focused]);

  const openMenu = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setMenuOpen(true);
  };
  const closeMenuSoon = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setMenuOpen(false), 140);
  };

  const size = small ? 132 : 168;
  const radius = small ? 116 : 152;
  const zone = (radius + 44) * 2;
  const firstName = user.name.split(" ")[0];
  const greeting = M.greeting(firstName, new Date().getHours());

  return (
    <div className="relative flex h-full flex-col text-ink">
      <AmbientBackground />

      <LayoutGroup>
        {/* top row: brand or docked mascot, then the mode switch */}
        <header className="relative z-20 flex h-16 shrink-0 items-center gap-3 px-4 sm:px-6">
          <AnimatePresence mode="popLayout" initial={false}>
            {view === "chat" ? (
              <motion.div key="docked" className="flex min-w-0 flex-1 items-center gap-3"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <motion.div layoutId="mascot-shell" transition={SPRING} className="shrink-0">
                  <Mascot size={44} status={status} onClick={() => { setView("chat"); focusInput(); }} aria-label={M.dockedLabel(STATUS_TEXT[status])} />
                </motion.div>
                <div className="min-w-0 leading-tight">
                  <p className="truncate text-sm font-semibold">{active?.title || M.untitled}</p>
                  <p className="flex items-center gap-1.5 text-2xs text-ink-2" aria-live="polite">
                    <span className={cn("size-1.5 rounded-full", status === "thinking" ? "animate-pulse bg-warn" : status === "error" ? "bg-crit" : status === "listening" ? "bg-cyan" : "bg-ok")} aria-hidden />
                    {MASCOT_NAME} · {STATUS_TEXT[status]}
                  </p>
                </div>
              </motion.div>
            ) : (
              <motion.div key="brand" className="flex flex-1 items-center gap-2 text-sm font-semibold"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <span className="grid size-7 place-items-center rounded-lg bg-navy text-2xs font-bold text-cyan">K</span>
                <span className="hidden sm:inline">KLX Learning Hub</span>
              </motion.div>
            )}
          </AnimatePresence>

          {view === "chat" && (
            <div className="flex items-center gap-1">
              <GlassIcon label={M.screens.title} onClick={() => setPanel("screens")}><Compass /></GlassIcon>
              <GlassIcon label={M.actions.history} onClick={() => setPanel("history")}><History /></GlassIcon>
              <GlassIcon label={M.actions.newChat} onClick={startNew}><MessageSquarePlus /></GlassIcon>
              <GlassIcon label={M.actions.minimize} onClick={minimize}><Minimize2 /></GlassIcon>
            </div>
          )}
          <ModeSwitch tone="glass" />
        </header>

        {/* body */}
        <main className="relative z-10 min-h-0 flex-1">
          {view === "stage" ? (
            <div className="flex h-full flex-col items-center justify-center px-4 pb-16">
              <motion.div className="text-center" initial={{ opacity: 0, y: 8 }} animate={{ opacity: composerOpen ? 0.7 : 1, y: 0 }} transition={SPRING}>
                <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{greeting}</h1>
                <p className="mt-1 text-sm text-ink-2">{M.stageHint}</p>
              </motion.div>

              <div
                className="relative -my-6 grid shrink-0 place-items-center rounded-full"
                style={{ width: zone, height: zone }}
                onPointerEnter={() => closeTimer.current && clearTimeout(closeTimer.current)}
                onPointerLeave={closeMenuSoon}
                onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) closeMenuSoon(); }}
              >
                <RadialMenu items={orbit} open={menuOpen} radius={radius} />
                <motion.div layoutId="mascot-shell" transition={SPRING} className="relative z-10">
                  <Mascot
                    size={size}
                    status={status}
                    aria-label={M.mascotLabel}
                    aria-expanded={menuOpen}
                    onPointerEnter={openMenu}
                    onFocus={openMenu}
                    onClick={summon}
                  />
                </motion.div>
              </div>

              <div className="relative z-20 w-full max-w-xl">
                <AnimatePresence>
                  {composerOpen && (
                    <MascotComposer
                      key="composer"
                      ref={inputRef}
                      emerge
                      value={draft}
                      onChange={setDraft}
                      onSend={() => send(draft)}
                      busy={!!pending}
                      attachment={chat.attachment}
                      onAttach={chat.setAttachment}
                      onFocusChange={setFocused}
                      onEscape={() => { if (!draft.trim()) setComposerOpen(false); }}
                    />
                  )}
                </AnimatePresence>
                <div className="mt-4 flex min-h-8 flex-wrap items-center justify-center gap-2">
                  {active && active.messages.length > 0 && (
                    <motion.button
                      initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: 0.1 }}
                      onClick={() => setView("chat")}
                      className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/80 bg-white/60 px-3.5 py-1.5 text-xs text-ink shadow-[0_4px_16px_rgb(23_52_71/0.08)] backdrop-blur-xl hover:bg-white"
                    >
                      <span className="text-ink-2">{M.continueChip}</span>
                      <span className="truncate font-medium">{active.title}</span>
                      <ArrowRight className="size-3.5 shrink-0 text-teal-700" aria-hidden />
                    </motion.button>
                  )}
                  {!composerOpen && !active && (
                    <p className="text-2xs text-ink-3">{M.idleHint}</p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col">
              <div
                className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 sm:px-6"
                aria-live="polite"
                onClickCapture={(e) => {
                  // In-app links in answers (next actions) open in the classic layout.
                  const a = (e.target as HTMLElement).closest("a[href^='/']");
                  if (a) setAway(true, miniOrigin());
                }}
              >
                <div className="mx-auto max-w-3xl space-y-6 pb-6">
                  {active?.messages.map((m, idx) => {
                    const question = active.messages[idx - 1]?.text || "";
                    return (
                      <motion.div key={m.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={SPRING}>
                        {m.role === "user" ? (
                          <UserBubble text={m.text} name={user.name} attachment={m.attachment} />
                        ) : (
                          <AssistantMessage msg={m} question={question} selected={selected === m.id} onSelect={() => setSelected(m.id)}
                            saved={chat.isSaved(m)} onSave={() => chat.toggleSave(m, question)} onRetry={() => send(question)} />
                        )}
                      </motion.div>
                    );
                  })}
                  {pending && (
                    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={SPRING}><Running /></motion.div>
                  )}
                  <div ref={endRef} />
                </div>
              </div>
              <div className="px-4 pb-5 pt-2 sm:px-6">
                <div className="mx-auto max-w-3xl">
                  <MascotComposer
                    ref={inputRef}
                    value={draft}
                    onChange={setDraft}
                    onSend={() => send(draft)}
                    busy={!!pending}
                    attachment={chat.attachment}
                    onAttach={chat.setAttachment}
                    onFocusChange={setFocused}
                  />
                  <p className="mt-1.5 text-center text-2xs text-ink-3">{ASSISTANT_COPY.composerHint}</p>
                </div>
              </div>
            </div>
          )}
        </main>
      </LayoutGroup>

      <HistoryPanel open={panel === "history"} onClose={() => setPanel(null)} onOpen={openConversation} onNew={startNew} />
      <PromptsPanel open={panel === "prompts"} onClose={() => setPanel(null)} onPick={(q) => { setPanel(null); send(q); }} />
      <ScreensPanel open={panel === "screens"} onClose={() => setPanel(null)} onGo={goTo} />
    </div>
  );
}

function GlassIcon({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.92 }}
      className="grid size-9 place-items-center rounded-full border border-white/70 bg-white/55 text-ink-2 shadow-[0_2px_10px_rgb(23_52_71/0.06)] backdrop-blur-xl transition-colors hover:text-ink [&_svg]:size-4"
    >
      {children}
    </motion.button>
  );
}

/* ---------------------------------------------------------------- panels */
function Scrim({ onClose }: { onClose: () => void }) {
  return (
    <motion.div className="absolute inset-0 z-30 bg-navy/10" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} aria-hidden />
  );
}

function HistoryPanel({ open, onClose, onOpen, onNew }: { open: boolean; onClose: () => void; onOpen: (id: string) => void; onNew: () => void }) {
  const { state, activeId, remove } = useAssistant();
  return (
    <AnimatePresence>
      {open && (
        <>
          <Scrim key="scrim" onClose={onClose} />
          <motion.aside
            key="history"
            role="dialog"
            aria-label={M.historyTitle}
            className="absolute inset-y-3 left-3 z-40 flex w-[min(22rem,calc(100%-1.5rem))] flex-col rounded-[22px] border border-white/80 bg-white/75 shadow-[0_20px_60px_rgb(23_52_71/0.18)] backdrop-blur-2xl"
            initial={{ x: "-110%" }} animate={{ x: 0 }} exit={{ x: "-110%" }} transition={SPRING}
          >
            <div className="flex items-center gap-2 border-b border-white/70 p-3">
              <p className="flex-1 pl-1 text-sm font-semibold">{M.historyTitle}</p>
              <GlassIcon label={M.actions.newChat} onClick={onNew}><MessageSquarePlus /></GlassIcon>
              <GlassIcon label={M.actions.close} onClick={onClose}><X /></GlassIcon>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {groupByDay(state.conversations).map((g, gi) => (
                <div key={g.label} className="mb-3">
                  <p className="px-2 pb-1 pt-1 text-2xs font-medium text-ink-2">{g.label}</p>
                  <ul>
                    {g.items.map((c, i) => (
                      <motion.li key={c.id} className="group relative"
                        initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ ...SPRING, delay: 0.04 * (gi * 4 + i) }}>
                        <button onClick={() => onOpen(c.id)} aria-current={c.id === activeId ? "true" : undefined}
                          className={cn("w-full rounded-xl px-2.5 py-2 pr-9 text-left text-xs transition-colors hover:bg-white", c.id === activeId && "bg-teal-50 font-medium")}>
                          <span className="block truncate">{c.title}</span>
                          <span className="block text-2xs font-normal text-ink-3">{M.questionCount(c.messages.filter((m) => m.role === "user").length)}</span>
                        </button>
                        <button onClick={() => remove(c.id)} aria-label={M.deleteLabel(c.title)}
                          className="absolute right-2 top-2 rounded-lg p-1 text-ink-3 opacity-0 hover:bg-line hover:text-ink focus:opacity-100 group-hover:opacity-100">
                          <Trash2 className="size-3.5" />
                        </button>
                      </motion.li>
                    ))}
                  </ul>
                </div>
              ))}
              {!state.conversations.length && <p className="px-2 py-8 text-center text-2xs text-ink-2">{M.historyEmpty}</p>}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function ScreensPanel({ open, onClose, onGo }: { open: boolean; onClose: () => void; onGo: (href: string) => void }) {
  const { user } = useShell();
  return (
    <AnimatePresence>
      {open && (
        <>
          <Scrim key="scrim" onClose={onClose} />
          <motion.div
            key="screens"
            role="dialog"
            aria-label={M.screens.title}
            className="absolute inset-x-3 bottom-3 top-20 z-40 mx-auto flex max-w-2xl flex-col rounded-[22px] border border-white/80 bg-white/80 p-4 shadow-[0_20px_60px_rgb(23_52_71/0.18)] backdrop-blur-2xl sm:top-auto sm:max-h-[70vh]"
            initial={{ y: "115%" }} animate={{ y: 0 }} exit={{ y: "115%" }} transition={SPRING}
          >
            <div className="mb-3 flex items-center gap-2">
              <Compass className="size-4 text-teal-700" aria-hidden />
              <p className="flex-1 text-sm font-semibold">{M.screens.title}</p>
              <GlassIcon label={M.actions.close} onClick={onClose}><X /></GlassIcon>
            </div>
            <ScreensList role={user.role} onGo={onGo} autoFocus />
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function PromptsPanel({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (q: string) => void }) {
  const { roster } = useAssistant();
  return (
    <AnimatePresence>
      {open && (
        <>
          <Scrim key="scrim" onClose={onClose} />
          <motion.div
            key="prompts"
            role="dialog"
            aria-label={M.promptsTitle}
            className="absolute inset-x-3 bottom-3 z-40 mx-auto max-w-2xl rounded-[22px] border border-white/80 bg-white/80 p-4 shadow-[0_20px_60px_rgb(23_52_71/0.18)] backdrop-blur-2xl"
            initial={{ y: "115%" }} animate={{ y: 0 }} exit={{ y: "115%" }} transition={SPRING}
          >
            <div className="mb-3 flex items-center gap-2">
              <Lightbulb className="size-4 text-teal-700" aria-hidden />
              <p className="flex-1 text-sm font-semibold">{M.promptsTitle}</p>
              <GlassIcon label={M.actions.close} onClick={onClose}><X /></GlassIcon>
            </div>
            <ul className="grid gap-2 sm:grid-cols-2">
              {(roster?.examples || []).map((q, i) => (
                <motion.li key={q} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: 0.03 * i }}>
                  <button onClick={() => onPick(q)}
                    className="group flex h-full w-full items-start gap-2.5 rounded-2xl border border-white bg-white/70 p-3 text-left text-sm transition-colors hover:border-teal-100 hover:bg-teal-50/70">
                    <ArrowRight className="mt-0.5 size-4 shrink-0 text-teal-700 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    {q}
                  </button>
                </motion.li>
              ))}
            </ul>
            {roster && (
              <p className="mt-3 text-2xs text-ink-3">
                {M.agentsLine(roster.agents.filter((a) => a.available).map((a) => a.name.replace(" Agent", "")).join(", "), roster.llm)}
              </p>
            )}
            {!roster && <p className="py-6 text-center text-2xs text-ink-2">{M.promptsLoading}</p>}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
