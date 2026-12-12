"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight, ArrowUp, Bot, Check, ChevronDown, CircleAlert, CircleCheck, Database, History, LoaderCircle, MessageSquarePlus,
  PanelRight, PanelRightClose, Pin, PinOff, Search, ShieldCheck, Sparkles, TriangleAlert, Trash2, Workflow,
} from "lucide-react";
import { useShell } from "@/layouts/AppShell";
import { ROLE_INFO } from "@/layouts/nav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tooltip } from "@/components/ui/misc";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Markdown } from "@/components/Markdown";
import { fmtDate, fmtDateTime, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AgentRoster, TraceStep } from "@/types/api";
import { ResponseBlocks, nextActions, proposedActions } from "./blocks";
import { groupByDay, titleFrom, type ChatMessage, type AssistantState } from "./store";
import { useAssistant } from "./AssistantProvider";
import { ActionCards } from "./ActionCards";
import { AttachButton, AttachmentChip, useFileDrop } from "./Attach";
import { useSidePanel } from "@/components/ui/split-row";
import { useMediaQuery } from "@/hooks/use-api";
import { ASSISTANT_COPY as T, ASSISTANT_PATH, ATTACH_COPY } from "./copy";

export const AGENT_SHORT: Record<string, string> = {
  "Supervisor Agent": "Supervisor",
  "Compliance Intelligence Agent": "Compliance",
  "Learning Recommendation Agent": "Learning",
  "IFCAM Reconciliation Agent": "IFCAM",
  "Executive Insights Agent": "Executive",
};

export function AssistantWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, meta } = useShell();
  const chat = useAssistant({ roster: true });
  const { state, active, activeId, setActiveId, pending, draft, setDraft, send, isSaved, toggleSave, lastAnswer, attachment, setAttachment } = chat;
  const roster = { data: chat.roster };
  const [selected, setSelected] = React.useState<string | null>(null);
  const [filter, setFilter] = React.useState("");
  const [historyOpen, setHistoryOpen] = React.useState(false);
  const [contextOpen, setContextOpen] = React.useState(false);
  const contextPanel = useSidePanel("assistant.context");
  const wide = useMediaQuery("(min-width: 1280px)");
  const endRef = React.useRef<HTMLDivElement | null>(null);
  const autoSent = React.useRef(false);

  const selectedMsg = active?.messages.find((m) => m.id === selected && m.response) || [...(active?.messages || [])].reverse().find((m) => m.response) || null;

  React.useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [active?.messages.length, pending]);

  // A fresh answer becomes the selected one, as before the state moved to the provider.
  React.useEffect(() => {
    if (lastAnswer && !lastAnswer.error) setSelected(lastAnswer.id);
  }, [lastAnswer]);

  React.useEffect(() => {
    const q = params.get("q");
    if (q && !autoSent.current) {
      autoSent.current = true;
      setActiveId(null);
      router.replace(ASSISTANT_PATH);
      setTimeout(() => send(q), 0);
    }
  }, [params, router, send]);

  const newChat = () => {
    chat.newChat();
    setSelected(null);
    setHistoryOpen(false);
  };

  const remove = (id: string) => {
    chat.remove(id);
    if (activeId === id) newChat();
  };

  const runningAgents = pending ? ["Supervisor Agent"] : [];
  const lastAgents = selectedMsg?.response?.agents || [];

  const rail = (
    <ConversationRail state={state} activeId={activeId} filter={filter} setFilter={setFilter} onNew={newChat} onRemove={remove}
      onOpen={(id, msgId) => { setActiveId(id); setSelected(msgId || null); setHistoryOpen(false); }} />
  );
  const context = (
    <ContextPanel roster={roster.data} selected={selectedMsg} sources={meta?.sources || []} referenceDate={meta?.reference_date} />
  );

  return (
    <div className="-mx-4 -mb-16 -mt-6 flex h-[calc(100dvh-3.5rem)] min-h-[34rem] sm:-mx-6 lg:-mx-8">
      <aside className="hidden w-64 shrink-0 flex-col border-r border-line bg-surface md:flex" aria-label="Conversations">{rail}</aside>

      <section className="flex min-w-0 flex-1 flex-col bg-canvas" aria-label="Conversation">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-3 sm:px-6">
          <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setHistoryOpen(true)} aria-label="Conversation history"><History /></Button>
          <div className="min-w-[14rem] flex-1">
            <h1 className="flex items-center gap-2 text-base font-semibold text-ink">
              <span className="grid size-6 place-items-center rounded-md bg-navy text-cyan"><Sparkles className="size-3.5" aria-hidden /></span>
              {T.title}
            </h1>
            <p className="text-xs text-ink-2">{T.subtitle(ROLE_INFO[user.role].label)}</p>
          </div>
          <AgentStrip roster={roster.data} running={runningAgents} last={pending ? [] : lastAgents} />
          <Tooltip content={wide ? (contextPanel.open ? "Hide context and evidence" : "Show context and evidence") : "Context and evidence"}>
            <Button variant="ghost" size="icon" onClick={() => (wide ? contextPanel.toggle() : setContextOpen(true))}
              aria-label={wide ? (contextPanel.open ? "Hide context and evidence" : "Show context and evidence") : "Context and evidence"}
              aria-expanded={wide ? contextPanel.open : contextOpen} className={cn(wide && contextPanel.open && "bg-subtle")}>
              {wide && contextPanel.open ? <PanelRightClose /> : <PanelRight />}
            </Button>
          </Tooltip>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6" aria-live="polite">
          <div className="mx-auto max-w-3xl space-y-6">
            {!active && !pending && <EmptyAssistant roster={roster.data} onPick={send} />}
            {active?.messages.map((m, idx) => {
              const question = active.messages[idx - 1]?.text || "";
              return m.role === "user" ? (
                <UserBubble key={m.id} text={m.text} name={user.name} attachment={m.attachment} />
              ) : (
                <AssistantMessage key={m.id} msg={m} question={question} selected={selectedMsg?.id === m.id} onSelect={() => setSelected(m.id)}
                  saved={isSaved(m)} onSave={() => toggleSave(m, question)} onRetry={() => send(question)} />
              );
            })}
            {pending && <Running />}
            <div ref={endRef} />
          </div>
        </div>

        <Composer value={draft} onChange={setDraft} onSend={() => send(draft)} busy={!!pending}
          attachment={attachment} onAttach={setAttachment} />
      </section>

      {contextPanel.open && <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-line bg-surface xl:block" aria-label="Context and evidence">{context}</aside>}

      <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
        <SheetContent side="left" className="w-72 p-0" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Conversation history</SheetTitle>
          <div className="flex h-full flex-col">{rail}</div>
        </SheetContent>
      </Sheet>
      <Sheet open={contextOpen} onOpenChange={setContextOpen}>
        <SheetContent side="right" className="max-w-sm p-0" aria-describedby={undefined}>
          <SheetHeader><SheetTitle>Context and evidence</SheetTitle></SheetHeader>
          <SheetBody className="p-0">{context}</SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/* ---------------------------------------------------------------- left rail */
function ConversationRail({ state, activeId, filter, setFilter, onNew, onOpen, onRemove }: {
  state: AssistantState; activeId: string | null; filter: string; setFilter: (v: string) => void;
  onNew: () => void; onOpen: (id: string, msgId?: string) => void; onRemove: (id: string) => void;
}) {
  const convs = state.conversations.filter((c) => !filter || c.title.toLowerCase().includes(filter.toLowerCase()));
  return (
    <>
      <div className="space-y-2 border-b border-line p-3">
        <Button variant="primary" className="w-full" onClick={onNew}><MessageSquarePlus /> {T.newConversation}</Button>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={T.searchConversations} aria-label={T.searchConversations}
            className="h-8 w-full rounded-[var(--radius-control)] border border-line bg-canvas pl-8 pr-2 text-xs outline-none focus:border-teal-700" />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {state.saved.length > 0 && (
          <div className="mb-3">
            <p className="px-2 pb-1 pt-1 text-2xs font-medium text-ink-2">{T.savedAnalyses}</p>
            <ul>
              {state.saved.map((s) => (
                <li key={s.id}>
                  <button onClick={() => onOpen(s.conversationId, s.messageId)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-ink hover:bg-subtle">
                    <Pin className="size-3.5 shrink-0 text-teal-700" aria-hidden />
                    <span className="truncate">{s.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {groupByDay(convs).map((g) => (
          <div key={g.label} className="mb-3">
            <p className="px-2 pb-1 pt-1 text-2xs font-medium text-ink-2">{g.label}</p>
            <ul>
              {g.items.map((c) => (
                <li key={c.id} className="group relative">
                  <button onClick={() => onOpen(c.id)} aria-current={c.id === activeId ? "true" : undefined}
                    className={cn("w-full rounded-md px-2 py-1.5 pr-8 text-left text-xs hover:bg-subtle", c.id === activeId ? "bg-teal-50 font-medium text-ink" : "text-ink")}>
                    <span className="block truncate">{c.title}</span>
                    <span className="block text-2xs font-normal text-ink-3">{c.messages.filter((m) => m.role === "user").length} question{c.messages.filter((m) => m.role === "user").length === 1 ? "" : "s"}</span>
                  </button>
                  <button onClick={() => onRemove(c.id)} aria-label={`Delete ${c.title}`}
                    className="absolute right-1.5 top-1.5 rounded p-1 text-ink-3 opacity-0 hover:bg-line hover:text-ink focus:opacity-100 group-hover:opacity-100">
                    <Trash2 className="size-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!state.conversations.length && <p className="px-2 py-6 text-center text-2xs text-ink-2">{T.noConversations}</p>}
      </div>
    </>
  );
}

/* ---------------------------------------------------------------- header agents */
function AgentStrip({ roster, running, last }: { roster: AgentRoster | null; running: string[]; last: string[] }) {
  if (!roster) return null;
  return (
    <ul className="hidden basis-full flex-wrap items-center gap-1 lg:flex 2xl:basis-auto" aria-label="Agents">
      {roster.agents.map((a) => {
        const isRunning = running.includes(a.name);
        const used = last.includes(a.name);
        const state = !a.available ? "Not available for this role" : isRunning ? "Running" : used ? "Answered the last question" : a.limited ? "Limited for this role" : "Ready";
        return (
          <li key={a.key}>
            <Tooltip content={<span><strong>{a.name}</strong><br />{state}</span>}>
              <span tabIndex={0} className={cn("inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-2xs font-medium",
                used ? "border-teal-100 bg-teal-50 text-teal-800" : a.available ? "border-line bg-surface text-ink-2" : "border-dashed border-line bg-transparent text-ink-3")}>
                <span className={cn("size-1.5 rounded-full", isRunning ? "animate-pulse bg-warn" : used ? "bg-teal" : a.available ? "bg-ok" : "bg-line-strong")} aria-hidden />
                {AGENT_SHORT[a.name] || a.name}
              </span>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}

/* ---------------------------------------------------------------- messages */
function EmptyAssistant({ roster, onPick }: { roster: AgentRoster | null; onPick: (q: string) => void }) {
  return (
    <div className="pt-6">
      <div className="mx-auto mb-6 grid size-12 place-items-center rounded-[var(--radius-card)] bg-navy text-cyan"><Sparkles className="size-6" aria-hidden /></div>
      <h2 className="text-center text-xl font-semibold text-ink">{T.emptyTitle}</h2>
      <p className="mx-auto mt-1 max-w-lg text-center text-sm text-ink-2">
        {T.emptyBody}
      </p>
      <ul className="mt-6 grid gap-2 sm:grid-cols-2">
        {(roster?.examples || []).map((q) => (
          <li key={q}>
            <button onClick={() => onPick(q)} className="group flex h-full w-full items-start gap-2.5 rounded-[var(--radius-card)] border border-line bg-surface p-3 text-left text-sm text-ink shadow-[var(--shadow-card)] transition-colors hover:border-teal-100 hover:bg-teal-50/50">
              <ArrowRight className="mt-0.5 size-4 shrink-0 text-teal-700 transition-transform group-hover:translate-x-0.5" aria-hidden />
              {q}
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-6 text-center text-2xs text-ink-2">{T.emptyFootnote}</p>
    </div>
  );
}

export function UserBubble({ text, name, attachment }: { text: string; name: string; attachment?: ChatMessage["attachment"] }) {
  return (
    <div className="flex justify-end gap-3">
      <div className="flex max-w-[85%] flex-col items-end gap-1.5">
        {attachment && <AttachmentChip name={attachment.name} size={attachment.size} className="bg-surface" />}
        <div className="rounded-[var(--radius-card)] rounded-tr-sm bg-navy px-4 py-2.5 text-sm text-white">{text}</div>
      </div>
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-subtle text-2xs font-semibold text-ink-2" aria-hidden>{initials(name)}</span>
    </div>
  );
}

export function Running() {
  return (
    <div className="flex gap-3" role="status">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-navy text-cyan" aria-hidden><Bot className="size-4" /></span>
      <div className="flex-1 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3">
        <p className="flex items-center gap-2 text-sm text-ink"><LoaderCircle className="size-4 animate-spin text-teal-700" aria-hidden /> {T.working}</p>
        <p className="mt-1 text-2xs text-ink-2">{T.workingDetail}</p>
      </div>
    </div>
  );
}

export function AssistantMessage({ msg, question, selected, onSelect, saved, onSave, onRetry }: {
  msg: ChatMessage; question: string; selected: boolean; onSelect: () => void; saved: boolean; onSave: () => void; onRetry: () => void;
}) {
  const [trace, setTrace] = React.useState(false);
  const res = msg.response;
  if (msg.error || !res) {
    return (
      <div className="flex gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-crit-50 text-crit-700" aria-hidden><CircleAlert className="size-4" /></span>
        <div className="flex-1 rounded-[var(--radius-card)] border border-crit/25 bg-crit-50 px-4 py-3 text-sm">
          <p className="font-medium text-crit-700">{T.failedTitle}</p>
          <p className="text-xs text-ink">{msg.error}</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={onRetry}>{T.tryAgain}</Button>
        </div>
      </div>
    );
  }
  const verified = res.grounding.every((g) => g.ok) && !res.mode.includes("rejected");
  const llm = res.mode.includes("llm") && !res.mode.includes("rejected");
  // An action request (assign, approve…) shows its cards only, not the data of the default question.
  const isAction = res.intents.some((i) => i.startsWith("action:"));
  const acts = isAction ? [] : nextActions(res);
  const proposed = isAction ? [] : proposedActions(res);
  return (
    <article className="flex gap-3" aria-label={T.answerLabel}>
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-navy text-cyan" aria-hidden><Bot className="size-4" /></span>
      <div className={cn("min-w-0 flex-1 rounded-[var(--radius-card)] border bg-surface shadow-[var(--shadow-card)] transition-colors", selected ? "border-teal-100 ring-2 ring-teal-50" : "border-line")} onClick={onSelect}>
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-4 py-2">
          {res.agents.map((a, i) => (
            <React.Fragment key={a}>
              {i > 0 && <ArrowRight className="size-3 text-ink-3" aria-hidden />}
              <Badge tone={i === 0 ? "outline" : "teal"}>{AGENT_SHORT[a] || a}</Badge>
            </React.Fragment>
          ))}
          <span className="ml-auto text-2xs text-ink-3">{fmtDateTime(res.generated_at)}</span>
        </div>
        <div className="px-4 py-3">
          <Markdown text={res.answer} />
          {res.actions && res.actions.length > 0 && <ActionCards msg={msg} actions={res.actions} />}
          {res.preview && res.preview.rows.length > 0 && <FilePreview preview={res.preview} />}
          {!isAction && <ResponseBlocks res={res} />}
          {proposed.length > 0 && (
            <div className="mt-3 rounded-[var(--radius-control)] border border-warn/30 bg-warn-50 px-3 py-2">
              <p className="text-2xs font-semibold text-warn-700">Proposed actions (need approval in the Compliance center)</p>
              <ul className="mt-1 list-disc pl-4 text-xs text-ink">{proposed.map((p) => <li key={p}>{p}</li>)}</ul>
            </div>
          )}
          {acts.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {acts.map((a) => (
                <Button key={a.href + a.label} asChild size="sm" variant="secondary"><Link href={a.href}>{a.label} <ArrowRight /></Link></Button>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-4 py-2 text-2xs text-ink-2">
          <span className={cn("inline-flex items-center gap-1 font-medium", verified ? "text-ok-700" : "text-warn-700")}>
            {verified ? <CircleCheck className="size-3.5" aria-hidden /> : <TriangleAlert className="size-3.5" aria-hidden />}
            {llm ? "LLM narrative, numbers verified" : verified ? "Deterministic, from tool results" : "LLM narrative rejected, template shown"}
          </span>
          <span className="inline-flex items-center gap-1"><Database className="size-3.5" aria-hidden /> {res.sources.length} source files</span>
          <span>Data as of {fmtDate(res.reference_date)}</span>
          {res.guardrails.prompt_injection_detected && <span className="inline-flex items-center gap-1 text-warn-700"><ShieldCheck className="size-3.5" aria-hidden /> Bypass attempt ignored</span>}
          <span className="ml-auto flex items-center gap-1">
            <button onClick={(e) => { e.stopPropagation(); setTrace(!trace); }} aria-expanded={trace} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-subtle hover:text-ink">
              <Workflow className="size-3.5" aria-hidden /> Execution trace <ChevronDown className={cn("size-3 transition-transform", trace && "rotate-180")} aria-hidden />
            </button>
            <button onClick={(e) => { e.stopPropagation(); onSave(); }} aria-pressed={saved} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-subtle hover:text-ink">
              {saved ? <PinOff className="size-3.5" aria-hidden /> : <Pin className="size-3.5" aria-hidden />} {saved ? "Saved" : "Save analysis"}
            </button>
          </span>
        </div>
        {trace && <ExecutionTrace steps={res.steps} question={question} traceId={res.trace_id} orchestrator={res.orchestrator} />}
      </div>
    </article>
  );
}

const STEP_ICON: Record<TraceStep["status"], { icon: typeof Check; cls: string }> = {
  done: { icon: Check, cls: "bg-teal-50 text-teal-800" },
  passed: { icon: ShieldCheck, cls: "bg-ok-50 text-ok-700" },
  flagged: { icon: TriangleAlert, cls: "bg-warn-50 text-warn-700" },
  fallback: { icon: TriangleAlert, cls: "bg-warn-50 text-warn-700" },
};

export function ExecutionTrace({ steps, question, traceId, orchestrator }: { steps: TraceStep[]; question: string; traceId: string; orchestrator: string }) {
  return (
    <div className="border-t border-line bg-subtle/50 px-4 py-3">
      <p className="mb-2 text-2xs text-ink-2">Steps, tool calls and checks for “{titleFrom(question)}”. Reasoning text is never shown. Trace {traceId}, {orchestrator}.</p>
      <ol className="relative space-y-3 before:absolute before:bottom-2 before:left-[11px] before:top-2 before:w-px before:bg-line-strong">
        {steps.map((s, i) => {
          const m = STEP_ICON[s.status];
          const Icon = m.icon;
          return (
            <li key={s.id + i} className="relative flex gap-3 animate-step" style={{ animationDelay: `${i * 60}ms` }}>
              <span className={cn("relative z-10 grid size-6 shrink-0 place-items-center rounded-full ring-4 ring-subtle", m.cls)}><Icon className="size-3.5" aria-hidden /></span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-ink">
                  {s.label}
                  {s.ms !== undefined && <span className="tnum font-normal text-ink-3">{s.ms} ms</span>}
                  {s.mode && <Badge tone="neutral">{s.mode}</Badge>}
                </p>
                <p className="text-2xs text-ink-2">{s.detail}</p>
                {s.tools && s.tools.length > 0 && (
                  <ul className="mt-1.5 space-y-1">
                    {s.tools.map((t, j) => (
                      <li key={j} className="flex flex-wrap items-center gap-1.5 rounded border border-line bg-surface px-2 py-1 text-2xs">
                        <span className="font-medium text-ink">{t.tool}</span>
                        <span className="truncate text-ink-2">{Object.keys(t.args).length ? JSON.stringify(t.args) : "no arguments"}</span>
                        <Badge tone={t.status === "ok" ? "ok" : t.status === "not_authorized" ? "crit" : "neutral"} className="ml-auto">{t.status}</Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ---------------------------------------------------------------- composer */
function Composer({ value, onChange, onSend, busy, attachment, onAttach }: {
  value: string; onChange: (v: string) => void; onSend: () => void; busy: boolean; attachment: File | null; onAttach: (f: File | null) => void;
}) {
  const ref = React.useRef<HTMLTextAreaElement | null>(null);
  const drop = useFileDrop((f) => { onAttach(f); ref.current?.focus(); });
  const canSend = (!!value.trim() || !!attachment) && !busy;
  React.useEffect(() => {
    if (!ref.current) return;
    ref.current.style.height = "0px";
    ref.current.style.height = `${Math.min(ref.current.scrollHeight, 160)}px`;
  }, [value]);
  return (
    <div className="border-t border-line bg-surface px-4 py-3 sm:px-6" {...drop.props}>
      <form className={cn("relative mx-auto max-w-3xl rounded-[var(--radius-card)] border border-line-strong bg-surface p-2 shadow-[var(--shadow-card)] focus-within:border-teal-700 focus-within:ring-2 focus-within:ring-teal-700/20",
        drop.over && "border-teal-700 ring-2 ring-teal-700/30")}
        onSubmit={(e) => { e.preventDefault(); if (canSend) onSend(); }}>
        {drop.over && <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-[inherit] bg-teal-50/90 text-xs font-medium text-teal-800">{ATTACH_COPY.dropHint}</div>}
        {attachment && <div className="px-1 pb-1.5"><AttachmentChip name={attachment.name} size={attachment.size} onRemove={() => onAttach(null)} /></div>}
        <div className="flex items-end gap-1">
        <AttachButton onFile={(f) => { onAttach(f); ref.current?.focus(); }} disabled={busy} />
        <label htmlFor="assistant-input" className="sr-only">{T.inputLabel}</label>
        <textarea id="assistant-input" ref={ref} rows={1} value={value} onChange={(e) => onChange(e.target.value)} maxLength={2000}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (canSend) onSend(); } }}
          placeholder={attachment ? ATTACH_COPY.placeholder : T.inputPlaceholder}
          className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-ink outline-none placeholder:text-ink-3" />
        <Button type="submit" variant="primary" size="icon" disabled={!canSend} aria-label={T.sendLabel} loading={busy}>
          {!busy && <ArrowUp />}
        </Button>
        </div>
      </form>
      <p className="mx-auto mt-1.5 max-w-3xl text-center text-2xs text-ink-3">{T.composerHint}</p>
    </div>
  );
}

/* ---------------------------------------------------------------- right panel */
function ContextPanel({ roster, selected, sources, referenceDate }: {
  roster: AgentRoster | null; selected: ChatMessage | null; sources: { key: string; file: string | null; records: number; status: string }[]; referenceDate?: string;
}) {
  const { user } = useShell();
  const res = selected?.response;
  return (
    <div className="divide-y divide-line text-xs">
      <section className="space-y-2 p-4">
        <h2 className="text-xs font-semibold text-ink">Session scope</h2>
        <div className="flex items-center gap-2">
          <Badge tone={ROLE_INFO[user.role].tone}>{ROLE_INFO[user.role].label}</Badge>
          <span className="text-ink-2">{ROLE_INFO[user.role].scope}</span>
        </div>
        <p className="text-ink-2">Reference date {referenceDate ? fmtDate(referenceDate) : "loading"}. Tools are bound to this scope on the server; a question cannot widen it.</p>
      </section>

      {res ? (
        <section className="space-y-3 p-4">
          <h2 className="text-xs font-semibold text-ink">Evidence for the selected answer</h2>
          <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1.5">
            <dt className="text-ink-2">Answer mode</dt><dd>{res.mode}</dd>
            <dt className="text-ink-2">Grounding</dt>
            <dd>{res.grounding.map((g) => <span key={g.agent} className="block">{AGENT_SHORT[g.agent] || g.agent}: {g.ok ? "passed" : "rejected"}{g.checked_numbers ? `, ${g.checked_numbers} numbers checked` : ""}</span>)}</dd>
            <dt className="text-ink-2">Guardrails</dt>
            <dd>{res.guardrails.prompt_injection_detected ? "Bypass attempt detected and ignored" : "No bypass attempt"}{res.guardrails.source_data_instructions_neutralised.length ? `; ${res.guardrails.source_data_instructions_neutralised.length} source fields neutralised` : ""}</dd>
            <dt className="text-ink-2">Intents</dt><dd>{res.intents.join(", ") || "default"}</dd>
            <dt className="text-ink-2">Generated</dt><dd className="tnum">{fmtDateTime(res.generated_at)}</dd>
            <dt className="text-ink-2">Trace</dt><dd className="tnum">{res.trace_id}</dd>
          </dl>
          <div>
            <p className="mb-1 font-medium text-ink">Tool calls ({res.tools.length})</p>
            <ul className="space-y-1">
              {res.tools.map((t, i) => (
                <li key={i} className="flex items-center gap-2 rounded border border-line px-2 py-1">
                  <span className="min-w-0 flex-1 truncate"><span className="font-medium">{t.tool}</span> <span className="text-ink-3">by {AGENT_SHORT[t.agent || ""] || t.agent}</span></span>
                  <Badge tone={t.status === "ok" ? "ok" : t.status === "not_authorized" ? "crit" : "neutral"}>{t.status}</Badge>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <p className="mb-1 font-medium text-ink">Data sources ({res.sources.length})</p>
            <ul className="space-y-0.5 text-ink-2">
              {res.sources.map((s) => <li key={s.key} className="flex justify-between gap-2"><span className="truncate" title={s.file || s.key}>{s.file || s.key}</span><span className="tnum shrink-0">{s.records?.toLocaleString("en-GB") ?? "–"}</span></li>)}
            </ul>
          </div>
          <div>
            <p className="mb-1 font-medium text-ink">Timings</p>
            <ul className="space-y-0.5 text-ink-2">{Object.entries(res.timings_ms).map(([a, ms]) => <li key={a} className="flex justify-between"><span>{AGENT_SHORT[a] || a}</span><span className="tnum">{ms} ms</span></li>)}</ul>
          </div>
        </section>
      ) : (
        <section className="space-y-2 p-4">
          <h2 className="text-xs font-semibold text-ink">How answers are grounded</h2>
          <ol className="list-decimal space-y-1 pl-4 text-ink-2">
            <li>Deterministic rules compute every value; agents only pick tools and explain.</li>
            <li>Tool results are sanitised: instructions found in source data are treated as data.</li>
            <li>With a language model, numbers absent from tool results reject the narrative and the template is shown.</li>
          </ol>
        </section>
      )}

      <section className="space-y-2 p-4">
        <h2 className="text-xs font-semibold text-ink">Agents</h2>
        <ul className="space-y-2">
          {(roster?.agents || []).map((a) => (
            <li key={a.key} className="flex gap-2">
              <span className={cn("mt-1 size-1.5 shrink-0 rounded-full", a.available ? "bg-ok" : "bg-line-strong")} aria-hidden />
              <div className="min-w-0">
                <p className={cn("font-medium", a.available ? "text-ink" : "text-ink-3")}>{a.name}{!a.available && " (not available for your role)"}{a.limited && " (limited)"}</p>
                <p className="text-2xs text-ink-2">{a.description}</p>
              </div>
            </li>
          ))}
        </ul>
        {roster && <p className="text-2xs text-ink-3">{roster.orchestrator}. Language model: {roster.llm ? "enabled, grounded" : "off, deterministic templates"}.</p>}
      </section>

      <section className="space-y-2 p-4">
        <h2 className="text-xs font-semibold text-ink">Data coverage</h2>
        <ul className="space-y-0.5 text-ink-2">
          {sources.filter((s) => s.status === "ok").slice(0, 20).map((s) => (
            <li key={s.key} className="flex justify-between gap-2"><span className="truncate" title={s.file || ""}>{s.file}</span><span className="tnum shrink-0">{s.records.toLocaleString("en-GB")}</span></li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** First rows of an attached file, as read by the server. */
function FilePreview({ preview }: { preview: { headers: string[]; rows: string[][] } }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-[var(--radius-control)] border border-line">
      <table className="w-full text-2xs">
        <thead className="bg-subtle text-ink-2">
          <tr>{preview.headers.map((h, i) => <th key={i} scope="col" className="whitespace-nowrap px-2 py-1.5 text-left font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {preview.rows.map((r, i) => (
            <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="max-w-48 truncate whitespace-nowrap px-2 py-1 text-ink">{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
