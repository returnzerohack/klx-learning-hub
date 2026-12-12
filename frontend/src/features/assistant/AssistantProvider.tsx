"use client";

import * as React from "react";
import { api } from "@/services/http";
import { useApi, useLocalStorage } from "@/hooks/use-api";
import type { AgentRoster, ChatResponse, SessionUser } from "@/types/api";
import { EMPTY, migrateLegacyStorage, storageKey, titleFrom, uid, upsert, type ActionOutcome, type ChatMessage, type Conversation, type AssistantState } from "./store";

/**
 * Conversation state shared by every assistant surface (the classic workspace and the mascot mode).
 * It lives in the app shell, so switching interface modes or pages never drops the active thread
 * or a request that is still running.
 */
export interface AssistantCtx {
  state: AssistantState;
  active: Conversation | null;
  activeId: string | null;
  setActiveId: (id: string | null) => void;
  /** The question being answered, or null. */
  pending: string | null;
  draft: string;
  setDraft: (v: string) => void;
  /** Sends the draft; with a file attached, the question is about that file. */
  send: (text: string) => Promise<void>;
  /** CSV / Excel file waiting to be sent with the next question. */
  attachment: File | null;
  setAttachment: (f: File | null) => void;
  /** Stores what happened to an action card, so it shows as done after a reload. */
  recordAction: (messageId: string, index: number, outcome: ActionOutcome) => void;
  newChat: () => void;
  remove: (id: string) => void;
  isSaved: (m: ChatMessage) => boolean;
  toggleSave: (m: ChatMessage, question: string) => void;
  /** Id and time of the latest answer (or error), so surfaces can select or react to it. */
  lastAnswer: { id: string; at: number; error: boolean } | null;
  roster: AgentRoster | null;
  /** The agent roster is fetched on first use, not on every page. */
  loadRoster: () => void;
}

const Ctx = React.createContext<AssistantCtx | null>(null);

export function useAssistant(opts?: { roster?: boolean }): AssistantCtx {
  const c = React.useContext(Ctx);
  if (!c) throw new Error("useAssistant must be used inside AssistantProvider");
  const { loadRoster } = c;
  React.useEffect(() => {
    if (opts?.roster) loadRoster();
  }, [opts?.roster, loadRoster]);
  return c;
}

export function AssistantProvider({ user, children }: { user: SessionUser; children: React.ReactNode }) {
  const [wantRoster, setWantRoster] = React.useState(false);
  const roster = useApi<AgentRoster>(wantRoster ? "/api/ai/agents" : null);
  // Runs once, during the first (client-only) render, before useLocalStorage reads the key.
  React.useState(() => migrateLegacyStorage(user.email, user.role));
  const [state, setState] = useLocalStorage<AssistantState>(storageKey(user.email, user.role), EMPTY);
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState("");
  const [attachment, setAttachment] = React.useState<File | null>(null);
  const [lastAnswer, setLastAnswer] = React.useState<AssistantCtx["lastAnswer"]>(null);

  const active = state.conversations.find((c) => c.id === activeId) || null;

  const send = React.useCallback(async (text: string) => {
    const file = attachment;
    const q = text.trim() || (file ? `Analyse ${file.name}` : "");
    if (!q || pending) return;
    setDraft("");
    setAttachment(null);
    const now = new Date().toISOString();
    const userMsg: ChatMessage = { id: uid(), role: "user", text: q, at: now, ...(file ? { attachment: { name: file.name, size: file.size } } : {}) };
    let conv: Conversation = active ? { ...active, messages: [...active.messages, userMsg], updatedAt: now }
      : { id: uid(), title: titleFrom(q), createdAt: now, updatedAt: now, messages: [userMsg] };
    setState((s) => upsert(s, conv));
    setActiveId(conv.id);
    setPending(q);
    try {
      let res: ChatResponse;
      if (file) {
        const form = new FormData();
        form.append("file", file);
        form.append("message", text.trim());
        res = await api<ChatResponse>("/api/ai/analyze-file", { form });
      } else {
        res = await api<ChatResponse>("/api/ai/chat", { body: { message: q } });
      }
      const msg: ChatMessage = { id: uid(), role: "assistant", text: res.answer, at: new Date().toISOString(), response: res };
      conv = { ...conv, messages: [...conv.messages, msg], updatedAt: msg.at };
      setLastAnswer({ id: msg.id, at: Date.now(), error: false });
    } catch (e) {
      const msg: ChatMessage = { id: uid(), role: "assistant", text: "", at: new Date().toISOString(), error: (e as Error).message };
      conv = { ...conv, messages: [...conv.messages, msg], updatedAt: msg.at };
      setLastAnswer({ id: msg.id, at: Date.now(), error: true });
    } finally {
      setState((s) => upsert(s, conv));
      setPending(null);
    }
  }, [active, pending, attachment, setState]);

  const newChat = React.useCallback(() => setActiveId(null), []);

  const isSaved = React.useCallback((m: ChatMessage) => state.saved.some((s) => s.messageId === m.id), [state.saved]);

  const toggleSave = React.useCallback((m: ChatMessage, question: string) => {
    if (!active) return;
    setState((s) => s.saved.some((x) => x.messageId === m.id)
      ? { ...s, saved: s.saved.filter((x) => x.messageId !== m.id) }
      : { ...s, saved: [{ id: uid(), conversationId: active.id, messageId: m.id, title: titleFrom(question), savedAt: new Date().toISOString() }, ...s.saved] });
  }, [active, setState]);

  const remove = React.useCallback((id: string) => {
    setState((s) => ({ conversations: s.conversations.filter((c) => c.id !== id), saved: s.saved.filter((x) => x.conversationId !== id) }));
    setActiveId((cur) => (cur === id ? null : cur));
  }, [setState]);

  const loadRoster = React.useCallback(() => setWantRoster(true), []);

  const recordAction = React.useCallback((messageId: string, index: number, outcome: ActionOutcome) => {
    setState((s) => ({
      ...s,
      conversations: s.conversations.map((c) => c.messages.some((m) => m.id === messageId)
        ? { ...c, messages: c.messages.map((m) => m.id === messageId ? { ...m, actionState: { ...m.actionState, [index]: outcome } } : m) }
        : c),
    }));
  }, [setState]);

  const value: AssistantCtx = {
    state, active, activeId, setActiveId, pending, draft, setDraft, send, attachment, setAttachment, recordAction, newChat, remove, isSaved, toggleSave,
    lastAnswer, roster: roster.data, loadRoster,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
