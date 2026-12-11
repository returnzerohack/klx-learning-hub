export const fmtDate = (iso?: string | null) => {
  if (!iso) return "Unavailable";
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

export const fmtNum = (n?: number | null, digits = 0) =>
  n === null || n === undefined ? "N/A" : n.toLocaleString("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const daysBetween = (fromIso: string, toIso: string) =>
  Math.round((new Date(toIso + "T00:00:00").getTime() - new Date(fromIso + "T00:00:00").getTime()) / 86400000);

export interface RateBlock {
  numerator: number;
  denominator: number;
  rate: number | null;
  display: string;
}

export type Status = "Compliant" | "At Risk" | "Non-Compliant" | "Unresolved" | "Not Applicable";

export const STATUS_ORDER: Status[] = ["Compliant", "At Risk", "Non-Compliant", "Unresolved", "Not Applicable"];
