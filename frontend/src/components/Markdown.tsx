"use client";

import React from "react";
import { cn } from "@/lib/utils";

/** Minimal, safe renderer for assistant answers: paragraphs, "- " lists, "> " notices, **bold** and links.
 *  Builds React elements (no HTML injection from source data). */
function inline(text: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|https?:\/\/[^\s)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={`${key}-${i++}`}>{t.slice(2, -2)}</strong>);
    else out.push(<a key={`${key}-${i++}`} href={t} target="_blank" rel="noreferrer">{t}</a>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) {
      const items = list;
      blocks.push(<ul key={`ul-${blocks.length}`}>{items.map((l, j) => <li key={j}>{inline(l, `li-${blocks.length}-${j}`)}</li>)}</ul>);
      list = [];
    }
  };
  text.split("\n").forEach((line, idx) => {
    const l = line.trimEnd();
    if (l.startsWith("- ")) {
      list.push(l.slice(2));
      return;
    }
    flush();
    if (!l.trim()) return;
    if (l.startsWith("> ")) blocks.push(<blockquote key={idx}>{inline(l.slice(2), `bq-${idx}`)}</blockquote>);
    else blocks.push(<p key={idx}>{inline(l, `p-${idx}`)}</p>);
  });
  flush();
  return <div className={cn("prose-answer text-sm leading-relaxed text-ink", className)}>{blocks}</div>;
}
