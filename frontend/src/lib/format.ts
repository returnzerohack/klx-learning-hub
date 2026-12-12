export const fmtDate = (iso?: string | null, opts: { short?: boolean } = {}) => {
  if (!iso) return "Unavailable";
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", opts.short ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
};

export const fmtDateTime = (iso?: string | null) => {
  if (!iso) return "Unavailable";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

export const fmtMonth = (ym: string) => {
  const d = new Date(`${ym}-01T00:00:00`);
  return d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
};

export const fmtNum = (n?: number | null, digits = 0) =>
  n === null || n === undefined ? "N/A" : n.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const fmtPct = (n?: number | null, digits = 1) => (n === null || n === undefined ? "N/A" : `${n.toFixed(digits)}%`);

export const daysBetween = (fromIso: string, toIso: string) =>
  Math.round((new Date(toIso.slice(0, 10) + "T00:00:00").getTime() - new Date(fromIso.slice(0, 10) + "T00:00:00").getTime()) / 86400000);

export const relDays = (days: number) => {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
};

export const initials = (name?: string | null) =>
  (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");
