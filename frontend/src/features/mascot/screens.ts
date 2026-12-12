import type { Role } from "@/types/api";
import { navFor, type NavItem } from "@/layouts/nav";

const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const VERB = /^(?:please\s+)?(?:open|go\s*to|goto|show(?:\s+me)?|take\s+me\s+to|navigate\s+to|switch\s+to|jump\s+to|ouvre|ouvrir|aller\s+(?:a|sur)|va\s+(?:a|sur)|affiche)\s+(?:the\s+|my\s+|la\s+|le\s+|les\s+|l'|mon\s+|ma\s+|mes\s+)?(.+?)(?:\s+(?:page|screen|tab|center|centre|view))?\s*[?.!]*$/;

/** Extra words people use for a screen, by href. */
const ALIASES: Record<string, string[]> = {
  "/dashboard": ["dashboard", "home", "overview", "accueil", "tableau de bord"],
  "/requests": ["approvals", "approval", "requests", "demandes", "validations"],
  "/people": ["team", "employees", "people", "equipe", "collaborateurs"],
  "/my-learning": ["my learning", "learning", "formations", "mes formations"],
  "/compliance": ["compliance", "conformite", "risks", "remediation"],
  "/assignments": ["assignments", "affectations"],
  "/catalogue": ["catalogue", "catalog", "courses", "cours"],
  "/certifications": ["certifications", "certificates", "certs"],
  "/insights": ["insights", "kpis", "kpi"],
  "/ifcam": ["ifcam"],
  "/data-sources": ["data sources", "imports", "import", "data", "uploads"],
  "/access": ["access", "approvers"],
  "/audit": ["audit", "audit log", "logs", "history log"],
  "/settings": ["settings", "parametres", "rules"],
  "/paths": ["paths", "learning paths", "parcours"],
  "/assistant": ["assistant", "chat"],
  "/notifications": ["notifications", "inbox"],
};

export function screensFor(role: Role): NavItem[] {
  return navFor(role).flatMap((g) => g.items);
}

/** "open compliance", "go to approvals", "ouvre le catalogue"… → the screen, when the role may open it. */
export function matchScreen(text: string, role: Role): NavItem | null {
  const m = VERB.exec(fold(text));
  if (!m) return null;
  return findScreen(m[1], role);
}

export function findScreen(query: string, role: Role): NavItem | null {
  const q = fold(query);
  if (!q) return null;
  const items = screensFor(role);
  return items.find((i) => fold(i.label) === q)
    || items.find((i) => (ALIASES[i.href] || []).includes(q))
    || items.find((i) => fold(i.label).includes(q) || (ALIASES[i.href] || []).some((a) => a.includes(q) || q.includes(a)))
    || null;
}

export function filterScreens(items: NavItem[], query: string): NavItem[] {
  const q = fold(query);
  if (!q) return items;
  return items.filter((i) => fold(`${i.label} ${i.description || ""} ${(ALIASES[i.href] || []).join(" ")}`).includes(q));
}
