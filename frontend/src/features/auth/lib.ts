import type { Role, SessionUser } from "@/types/api";

export const homeFor = (u: Pick<SessionUser, "role"> | null | undefined) => (u?.role === "Finance" ? "/requests" : "/dashboard");

export interface PasswordCheck {
  id: string;
  label: string;
  ok: boolean;
}

/** Mirrors the server rules (app/services/accounts.py) for instant feedback. The server stays the judge. */
export function passwordChecks(password: string, email = "", min = 12): PasswordCheck[] {
  const low = password.toLowerCase();
  const parts = email.split("@")[0]?.toLowerCase().replace(/_/g, ".").split(".").filter((p) => p.length >= 4) ?? [];
  return [
    { id: "length", label: `At least ${min} characters`, ok: password.length >= min },
    { id: "varied", label: "Not the same few characters repeated", ok: new Set(password).size >= 5 },
    { id: "personal", label: "Doesn't contain your name or email", ok: password.length > 0 && !parts.some((p) => low.includes(p)) },
  ];
}

/** 0..4, for the meter only. Length counts most; mixing character kinds helps. */
export function passwordScore(password: string): 0 | 1 | 2 | 3 | 4 {
  if (!password) return 0;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  const unique = new Set(password).size;
  let s = 0;
  if (password.length >= 8) s++;
  if (password.length >= 12) s++;
  if (password.length >= 16 || (password.length >= 12 && kinds >= 3)) s++;
  if (password.length >= 20 && unique >= 10) s++;
  if (unique < 5) s = Math.min(s, 1);
  return Math.min(4, s) as 0 | 1 | 2 | 3 | 4;
}

export const SCORE_LABEL = ["Too short", "Weak", "Fair", "Good", "Strong"] as const;

export const ROLE_COPY: Record<Role, { title: string; sees: string }> = {
  Employee: { title: "Employee", sees: "Your obligations, deadlines, learning history, requests and certifications." },
  Manager: { title: "Manager", sees: "Your direct reports: risks, deadlines, reminders and Manager-stage approvals." },
  Training: { title: "Training", sees: "The whole company: compliance, KPIs, IFCAM, catalogue and configuration." },
  Finance: { title: "Finance", sees: "Paid training requests at the Finance stage. No learning history." },
};

/** "Chrome on macOS" from a user-agent string, for the sessions list. */
export function describeDevice(ua: string, client: "web" | "api"): string {
  if (client === "api") return /chrome-extension|Chrome/.test(ua) && !/python|curl/i.test(ua) ? "Browser extension" : "API client";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

/** Remove what this browser keeps for the signed-in person (profile, assistant history). */
export function clearLocalUserData() {
  try {
    for (const k of Object.keys(window.localStorage)) {
      if (k === "klx.user" || k === "klx.session" || k.startsWith("klx.assistant.")) window.localStorage.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
}
