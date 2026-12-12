import {
  BadgeCheck, ChartColumn, ClipboardList, Database, GitCompareArrows, GraduationCap, Inbox, KeyRound, LayoutDashboard,
  Dna, Library, Radar, Route, ScrollText, Send, Settings, Sparkles, Users, type LucideIcon,
} from "lucide-react";
import type { Role } from "@/types/api";
import { ASSISTANT_COPY, ASSISTANT_PATH } from "@/features/assistant/copy";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  roles: Role[];
  labelFor?: Partial<Record<Role, string>>;
  description?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const ALL: Role[] = ["Employee", "Manager", "Training", "Finance"];

/** Role-based navigation (UI brief v2, section 1). Hiding a link is a convenience: the API enforces scope. */
export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { href: "/dashboard", label: "Learning intelligence", icon: LayoutDashboard, roles: ["Employee", "Manager", "Training"],
        labelFor: { Employee: "My overview", Manager: "Team overview" }, description: "Compliance, risks and KPIs at a glance" },
    ],
  },
  {
    label: "Learning",
    items: [
      { href: "/catalogue", label: "Catalogue", icon: Library, roles: ["Employee", "Manager", "Training"], description: "Find courses, enrol or request training" },
      { href: "/my-learning", label: "My learning", icon: GraduationCap, roles: ["Employee"], description: "Obligations, history, certifications and access" },
      { href: "/paths", label: "Learning paths", icon: Route, roles: ["Employee", "Manager", "Training"], description: "Path definitions and progress" },
      { href: "/requests", label: "Training requests", icon: Send, roles: ["Employee"], description: "Submit and follow your requests" },
    ],
  },
  {
    label: "Compliance",
    items: [
      { href: "/compliance", label: "Compliance center", icon: Radar, roles: ["Employee", "Manager", "Training"], description: "Forecast, risk register and remediation" },
      { href: "/assignments", label: "Assignments", icon: ClipboardList, roles: ["Manager", "Training"], description: "Mandatory and recommended training" },
      { href: "/certifications", label: "Certifications", icon: BadgeCheck, roles: ["Employee", "Manager", "Training"], description: "Register and validate certifications" },
    ],
  },
  {
    label: "Team",
    items: [
      { href: "/people", label: "Employees", icon: Users, roles: ["Manager", "Training"], labelFor: { Manager: "My team" }, description: "Profiles and drill-down" },
      { href: "/requests", label: "Approvals", icon: Inbox, roles: ["Manager", "Training", "Finance"], description: "Decide training requests at your stage" },
    ],
  },
  {
    label: "Intelligence",
    items: [
      { href: ASSISTANT_PATH, label: ASSISTANT_COPY.navLabel, icon: Sparkles, roles: ALL, description: ASSISTANT_COPY.navDescription },
      { href: "/insights", label: "Executive insights", icon: ChartColumn, roles: ["Manager", "Training"], labelFor: { Manager: "Team insights" }, description: "KPI dictionary and AI insights" },
      { href: "/regulatory-dna", label: "Regulatory DNA", icon: Dna, roles: ["Manager", "Training"], description: "Regulations, roles, competencies and learning" },
      { href: "/ifcam", label: "IFCAM center", icon: GitCompareArrows, roles: ["Training"], description: "Directory reconciliation and change report" },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/data-sources", label: "Data sources", icon: Database, roles: ["Training"], description: "Sources, imports and diagnostics" },
      { href: "/access", label: "Access & approvers", icon: KeyRound, roles: ["Training"], description: "Role scopes and approver identities" },
      { href: "/audit", label: "Audit log", icon: ScrollText, roles: ALL, description: "Who did what, when" },
      { href: "/settings", label: "Settings", icon: Settings, roles: ALL, description: "Business rules and parameters" },
    ],
  },
];

export function navFor(role: Role): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)).map((i) => ({ ...i, label: i.labelFor?.[role] || i.label })) }))
    .filter((g) => g.items.length);
}

export function findNav(pathname: string, role: Role): { group: NavGroup; item: NavItem } | null {
  for (const g of navFor(role)) {
    for (const i of g.items) {
      if (pathname === i.href || pathname.startsWith(i.href + "/")) return { group: g, item: i };
    }
  }
  if (pathname.startsWith("/notifications")) return { group: { label: "Account", items: [] }, item: { href: "/notifications", label: "Notifications", icon: Inbox, roles: ALL } };
  return null;
}

export const ROLE_INFO: Record<Role, { label: string; scope: string; tone: "teal" | "info" | "navy" | "neutral" }> = {
  Employee: { label: "Employee", scope: "Your own records", tone: "teal" },
  Manager: { label: "Manager", scope: "Your direct reports", tone: "info" },
  Training: { label: "Training", scope: "Whole company", tone: "navy" },
  Finance: { label: "Finance", scope: "Paid approvals only", tone: "neutral" },
};
