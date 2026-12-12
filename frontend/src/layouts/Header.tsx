"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, ChevronRight, LogOut, Menu, Repeat, Search, ShieldCheck, Sparkles, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { clearLocalUserData, homeFor } from "@/features/auth/lib";
import type { Role, SessionUser } from "@/types/api";
import { api, setSession } from "@/services/http";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Kbd } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Popover, PopoverContent, PopoverTrigger } from "@/components/ui/menu";
import { fmtDateTime, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { findNav, ROLE_INFO } from "./nav";
import { useShell } from "./AppShell";
import { ModeSwitch } from "@/features/ui-mode/ModeSwitch";
import { ASSISTANT_COPY, assistantHref } from "@/features/assistant/copy";

/** `menuAlways`: show the navigation button at every width (pages that hide the sidebar). */
export function Header({ onMenu, crumb, menuAlways }: { onMenu: () => void; crumb: string | null; menuAlways?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, setUser, unread, latest, refreshNotifications, openSearch } = useShell();
  const found = findNav(pathname, user.role);
  const role = ROLE_INFO[user.role];

  const signOut = async (then = "/login?reason=signed-out") => {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch {
      /* already expired: nothing to end on the server */
    }
    setSession(null);
    clearLocalUserData();
    router.replace(then);
  };

  const switchTo = async (role: Role) => {
    try {
      const r = await api<{ user: SessionUser }>("/api/auth/switch-role", { body: { role } });
      setUser({ ...user, ...r.user, roles: user.roles });
      toast.success(`Now working as ${ROLE_INFO[role].label}.`);
      router.push(homeFor(r.user));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const otherRoles = (user.roles ?? []).filter((r) => r !== user.role);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface/95 px-3 backdrop-blur sm:px-5">
      <Button variant="ghost" size="icon" className={menuAlways ? undefined : "lg:hidden"} onClick={onMenu} aria-label="Open navigation">
        <Menu />
      </Button>

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol className="flex min-w-0 items-center gap-1 text-sm">
          {found && (
            <>
              <li className="hidden shrink-0 text-ink-2 sm:block">{found.group.label}</li>
              <li className="hidden shrink-0 text-ink-3 sm:block" aria-hidden><ChevronRight className="size-3.5" /></li>
              <li className={cn("truncate", crumb ? "text-ink-2" : "font-medium text-ink")}>
                {crumb ? <Link href={found.item.href} className="hover:text-ink">{found.item.label}</Link> : found.item.label}
              </li>
              {crumb && (
                <>
                  <li className="shrink-0 text-ink-3" aria-hidden><ChevronRight className="size-3.5" /></li>
                  <li className="truncate font-medium text-ink" aria-current="page">{crumb}</li>
                </>
              )}
            </>
          )}
        </ol>
      </nav>

      <button
        onClick={openSearch}
        className="hidden h-9 w-72 items-center gap-2 rounded-[var(--radius-control)] border border-line bg-canvas px-3 text-sm text-ink-2 transition-colors hover:border-line-strong md:flex"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1 text-left">Search people, courses, pages</span>
        <Kbd>⌘K</Kbd>
      </button>
      <Button variant="ghost" size="icon" className="md:hidden" onClick={openSearch} aria-label="Search">
        <Search />
      </Button>

      <ModeSwitch className="hidden sm:grid" labelClassName="hidden xl:inline" />

      <Button variant="subtle" size="md" onClick={() => router.push(assistantHref())} className="hidden sm:inline-flex">
        <Sparkles /> {ASSISTANT_COPY.askButton}
      </Button>

      <Popover onOpenChange={(o) => o && refreshNotifications()}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
            <Bell />
            {unread > 0 && (
              <span className="tnum absolute right-1 top-1 grid min-w-4 place-items-center rounded-full bg-crit px-1 text-[0.625rem] font-semibold leading-4 text-white">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-96 p-0">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            {unread > 0 && (
              <button className="inline-flex items-center gap-1 text-xs text-teal-700 hover:underline"
                onClick={() => api("/api/notifications/read-all", { method: "POST" }).then(refreshNotifications)}>
                <CheckCheck className="size-3.5" /> Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 overflow-y-auto">
            {latest.length === 0 && <li className="px-4 py-8 text-center text-xs text-ink-2">No notifications for this session yet.</li>}
            {latest.map((n) => (
              <li key={n.id} className="border-b border-line px-4 py-3 last:border-0">
                <div className="flex items-start gap-2">
                  <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-teal")} aria-hidden />
                  <div className="min-w-0">
                    <p className={cn("text-xs", n.read ? "text-ink-2" : "font-medium text-ink")}>{n.title}</p>
                    {n.body && <p className="mt-0.5 line-clamp-2 text-2xs text-ink-2">{n.body}</p>}
                    <p className="mt-1 text-2xs text-ink-3">{fmtDateTime(n.created_at)}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="border-t border-line px-4 py-2.5">
            <Link href="/notifications" className="text-xs font-medium text-teal-700 hover:underline">View all notifications</Link>
          </div>
        </PopoverContent>
      </Popover>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex items-center gap-2 rounded-[var(--radius-control)] py-1 pl-1 pr-2 hover:bg-subtle" aria-label={`Account: ${user.name}, ${role.label} session`}>
            <span className="grid size-8 place-items-center rounded-full bg-navy text-2xs font-semibold text-white">{initials(user.name)}</span>
            <span className="hidden text-left leading-tight xl:block">
              <span className="block max-w-40 truncate text-xs font-medium text-ink">{user.name}</span>
              <span className="block text-2xs text-ink-2">{role.scope}</span>
            </span>
            <Badge tone={role.tone} className="hidden sm:inline-flex">{role.label}</Badge>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-64">
          <DropdownMenuLabel>
            <span className="block text-sm font-medium text-ink">{user.name}</span>
            <span className="block truncate">{user.email}</span>
            <span className="mt-1 block">{role.label} session, scope: {role.scope.toLowerCase()}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {!user.demo && otherRoles.map((r) => (
            <DropdownMenuItem key={r} onSelect={() => switchTo(r)}><Repeat /> Switch to {ROLE_INFO[r].label}</DropdownMenuItem>
          ))}
          {user.demo && <DropdownMenuItem onSelect={() => signOut("/login")}><Repeat /> Try another demo role</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => router.push("/account")}><ShieldCheck /> Account and security</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => signOut()}><LogOut /> Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
