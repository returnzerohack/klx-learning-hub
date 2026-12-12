"use client";

import type { ChatResponse } from "@/types/api";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: string;
  response?: ChatResponse;
  error?: string;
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

export interface CopilotState {
  conversations: Conversation[];
  saved: SavedAnalysis[];
}

export const EMPTY: CopilotState = { conversations: [], saved: [] };
const MAX_CONVERSATIONS = 15;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export function storageKey(email: string, role: string) {
  return `klx.copilot.${email.toLowerCase()}.${role}`;
}

export function titleFrom(text: string) {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}

export function upsert(state: CopilotState, conv: Conversation): CopilotState {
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
