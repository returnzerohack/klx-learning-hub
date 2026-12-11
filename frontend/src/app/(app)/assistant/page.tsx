"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Markdown } from "@/components/Markdown";
import { useShell } from "@/components/Shell";
import { Button, PageHeader, Textarea } from "@/components/ui";

interface Answer {
  trace_id: string; answer: string; agents: string[]; intents: string[]; tools: { tool: string; status: string }[]; mode: string;
  grounding: { agent: string; ok: boolean; unverified_numbers: string[] }[];
  guardrails: { prompt_injection_detected: boolean; source_data_instructions_neutralised: string[]; scope: string; llm: boolean };
}
interface Turn { q: string; a?: Answer; error?: string }

const SUGGESTIONS: Record<string, string[]> = {
  Employee: ["What mandatory training is still pending?", "When is my next deadline?", "Am I compliant?", "What do you recommend I learn next?"],
  Manager: ["Which direct reports are at risk?", "Which direct reports are non-compliant?", "How is my team doing on compliance?", "Who will become non-compliant within the next 30 days?"],
  Training: ["Show compliance by BU", "How much overdue training do we have?", "What changed in the IFCAM directory and what are the exceptions?", "Which employees are at risk of becoming non-compliant within the next 30 days, and what actions should we take?"],
  Finance: ["What can I see as Finance?"],
};

export default function Assistant() {
  const { user, meta } = useShell();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // scrollIntoView may return a Promise in recent browsers: never return it from an effect
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  const ask = async (question: string) => {
    if (!question.trim() || busy) return;
    setBusy(true);
    setQ("");
    setTurns((t) => [...t, { q: question }]);
    try {
      const a = await api<Answer>("/api/ai/chat", { body: { message: question } });
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, a } : x)));
    } catch (e) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, error: (e as Error).message } : x)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Assistant"
        intro={`A supervisor agent routes your question to specialist agents. Every value comes from the same rules as the dashboards, limited to your ${user.role} scope. ${meta?.llm.enabled ? `Answers are written by ${meta.llm.model}; numbers are checked against the data.` : "No language model is configured, so answers are generated directly from the data."}`}
      />
      <div className="grid gap-5 lg:grid-cols-[1fr_18rem]">
        <div className="flex min-h-[28rem] flex-col rounded-[10px] border border-rule bg-surface">
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {!turns.length && <p className="text-sm text-muted">Ask about obligations, deadlines, risks, courses or the IFCAM directory, or pick a question on the right.</p>}
            {turns.map((t, i) => (
              <div key={i} className="space-y-2">
                <div className="ml-auto w-fit max-w-[85%] rounded-[10px] bg-teal-soft px-3 py-2 text-sm">{t.q}</div>
                {t.error && <p className="text-sm text-crit">{t.error}</p>}
                {!t.a && !t.error && <p className="text-sm text-muted">Working on it…</p>}
                {t.a && (
                  <div className="rounded-[10px] border border-rule px-4 py-3">
                    <Markdown text={t.a.answer} />
                    <details className="mt-3 border-t border-rule pt-2 text-xs text-muted">
                      <summary className="cursor-pointer">How this answer was produced</summary>
                      <dl className="mt-2 grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1">
                        <dt>Agents</dt><dd>{t.a.agents.join(", ")}</dd>
                        <dt>Intents</dt><dd>{t.a.intents.join(", ")}</dd>
                        <dt>Tools</dt><dd>{t.a.tools.map((x) => `${x.tool} (${x.status})`).join(", ") || "none"}</dd>
                        <dt>Mode</dt><dd>{t.a.mode}</dd>
                        <dt>Grounding</dt><dd>{t.a.grounding.map((g) => `${g.agent}: ${g.ok ? "all numbers verified" : `unverified ${g.unverified_numbers.join(", ")}`}`).join("; ")}</dd>
                        <dt>Guardrails</dt><dd>scope {t.a.guardrails.scope}; injection {t.a.guardrails.prompt_injection_detected ? "detected and refused" : "none"}; source-data instructions neutralised: {t.a.guardrails.source_data_instructions_neutralised.length}</dd>
                        <dt>Trace</dt><dd>{t.a.trace_id}</dd>
                      </dl>
                    </details>
                  </div>
                )}
              </div>
            ))}
            <div ref={end} />
          </div>
          <form className="flex gap-2 border-t border-rule p-3" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
            <Textarea rows={2} className="flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask a question" aria-label="Question"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(q); } }} />
            <Button variant="primary" type="submit" disabled={busy || !q.trim()}>Ask</Button>
          </form>
        </div>
        <aside>
          <h2 className="mb-2 text-sm font-semibold">Questions for your role</h2>
          <ul className="flex flex-col gap-2">
            {(SUGGESTIONS[user.role] || []).map((s) => (
              <li key={s}><button onClick={() => ask(s)} disabled={busy} className="w-full rounded-[6px] border border-rule bg-surface px-3 py-2 text-left text-sm hover:bg-teal-soft">{s}</button></li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-muted">The assistant proposes actions; a manager or Training administrator approves them. It cannot change your role or show people outside your scope.</p>
        </aside>
      </div>
    </>
  );
}
