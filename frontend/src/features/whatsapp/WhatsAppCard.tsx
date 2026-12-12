"use client";

import * as React from "react";
import { Copy, ExternalLink, MessageCircle, Unlink } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/services/http";
import { useAction, useApi } from "@/hooks/use-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/data/states";
import { fmtDateTime } from "@/lib/format";
import { MASCOT_NAME } from "@/features/assistant/copy";

interface Status {
  configured: boolean;
  number: string | null;
  links: { id: string; phone: string; linked_at: string; last_message_at: string | null }[];
}
interface LinkCode { code: string; expires_at: string; message: string; number: string | null; deep_link: string | null }

/** Link a WhatsApp number to this session, so the assistant can be used from WhatsApp with the same role. */
export function WhatsAppCard({ className }: { className?: string }) {
  const s = useApi<Status>("/api/whatsapp/status");
  const act = useAction();
  const [code, setCode] = React.useState<LinkCode | null>(null);

  const getCode = () => act.run(async () => { const r = await api<LinkCode>("/api/whatsapp/link-code", { method: "POST" }); setCode(r); return r; });
  const unlink = (id: string) => act.run(async () => { await api(`/api/whatsapp/links/${id}`, { method: "DELETE" }); s.reload(); }, "Number unlinked.");
  const copy = async (text: string) => { await navigator.clipboard.writeText(text); toast.success("Copied"); };

  // Refresh the list while a code is shown, so the new link appears once the message is sent.
  React.useEffect(() => {
    if (!code) return;
    const t = setInterval(s.reload, 5000);
    return () => clearInterval(t);
  }, [code, s.reload]);

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><MessageCircle className="size-4 text-teal-700" aria-hidden /> {MASCOT_NAME} on WhatsApp</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-xs text-ink-2">
          Ask questions, assign, approve or send a CSV from WhatsApp. The assistant answers with this session&apos;s role and scope,
          and actions run only after you reply <strong>confirm</strong>. You can unlink at any time.
        </p>
        {s.data && !s.data.configured && (
          <Notice>WhatsApp isn&apos;t set up on this server yet. An administrator adds the Meta credentials described in docs/WHATSAPP.md.</Notice>
        )}
        {s.data?.configured && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" onClick={getCode} loading={act.busy}>Link my WhatsApp</Button>
            {s.data.number && <span className="text-xs text-ink-2">Business number {s.data.number}</span>}
          </div>
        )}
        {code && (
          <div className="rounded-[var(--radius-control)] border border-teal-700/25 bg-teal-50 p-3 text-xs text-ink">
            <p>Send this message from your phone{code.number ? ` to ${code.number}` : ""} within 15 minutes:</p>
            <p className="mt-1.5 flex items-center gap-2">
              <code className="rounded bg-surface px-2 py-1 text-base font-semibold tracking-widest">{code.message}</code>
              <Button size="icon-sm" variant="ghost" aria-label="Copy the message" onClick={() => copy(code.message)}><Copy /></Button>
            </p>
            {code.deep_link && (
              <a href={code.deep_link} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 font-medium text-teal-700 hover:underline">
                Open WhatsApp with the message ready <ExternalLink className="size-3.5" aria-hidden />
              </a>
            )}
          </div>
        )}
        {!!s.data?.links.length && (
          <ul className="divide-y divide-line rounded-[var(--radius-control)] border border-line">
            {s.data.links.map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-3 py-2 text-xs">
                <span className="font-medium text-ink">{l.phone}</span>
                <span className="text-ink-2">linked {fmtDateTime(l.linked_at)}{l.last_message_at ? ` · last message ${fmtDateTime(l.last_message_at)}` : ""}</span>
                <Button size="sm" variant="ghost" className="ml-auto" onClick={() => unlink(l.id)} disabled={act.busy}><Unlink /> Unlink</Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
