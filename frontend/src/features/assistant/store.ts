"use client";

import type { ChatResponse } from "@/types/api";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: string;
  response?: ChatResponse;
  error?: string;
  /** File attached to a question (the file itself is not kept). */
  attachment?: { name: string; size: number };
  /** Outcome of each confirmed or dismissed action card, by card index. */
  actionState?: Record<number, ActionOutcome>;
}

export interface ActionOutcome {
  status: "done" | "dismissed" | "failed";
  message: string;
  href?: string;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface SavedAnalysis {
  id: string;
  conversationId: string;
  messageId: string;
  title: string;
  savedAt: string;
}

export interface AssistantState {
  conversations: Conversation[];
  saved: SavedAnalysis[];
}

export const EMPTY: AssistantState = { conversations: [], saved: [] };
const MAX_CONVERSATIONS = 15;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function storageKey(email: string, role: string) {
  return `klx.assistant.${email.toLowerCase()}.${role}`;
}

/** Moves history saved under the former "copilot" key, so renaming loses no conversations. Run before reading. */
export function migrateLegacyStorage(email: string, role: string) {
  try {
    const legacy = `klx.copilot.${email.toLowerCase()}.${role}`;
    const old = window.localStorage.getItem(legacy);
    if (old === null) return;
    if (window.localStorage.getItem(storageKey(email, role)) === null) window.localStorage.setItem(storageKey(email, role), old);
    window.localStorage.removeItem(legacy);
  } catch {
    /* storage unavailable */
  }
}

export function titleFrom(text: string) {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}

export function upsert(state: AssistantState, conv: Conversation): AssistantState {
  const rest = state.conversations.filter((c) => c.id !== conv.id);
  const conversations = [conv, ...rest].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, MAX_CONVERSATIONS);
  const keep = new Set(conversations.map((c) => c.id));
  return { conversations, saved: state.saved.filter((s) => keep.has(s.conversationId)) };
}

export function groupByDay(convs: Conversation[]) {
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86400000).toDateString();
  const groups: { label: string; items: Conversation[] }[] = [];
  for (const c of convs) {
    const d = new Date(c.updatedAt).toDateString();
    const label = d === today ? "Today" : d === yesterday ? "Yesterday" : "Earlier";
    const g = groups.find((x) => x.label === label);
    if (g) g.items.push(c);
    else groups.push({ label, items: [c] });
  }
  return groups;
}
