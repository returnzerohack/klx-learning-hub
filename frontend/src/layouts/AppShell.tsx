"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { api, getSession, setSession } from "@/services/http";
import { useApi, useLocalStorage } from "@/hooks/use-api";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { EmptyState } from "@/components/data/states";
import { Button } from "@/components/ui/button";
import type { Meta, Notification, SessionUser } from "@/types/api";
import { findNav, NAV } from "./nav";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { CommandPalette } from "./CommandPalette";
import { AssistantProvider } from "@/features/assistant/AssistantProvider";
import { ASSISTANT_PATH } from "@/features/assistant/copy";
import { UiModeProvider, useUiMode } from "@/features/ui-mode/UiModeProvider";
import { MascotLayer } from "@/features/mascot/MascotMode";
import { MiniCompanion } from "@/features/mascot/MiniCompanion";
import { CourseDrawerProvider } from "@/features/catalogue/CourseDrawer";
import { useMediaQuery } from "@/hooks/use-api";
import { playAlertSound, primeAlertSound } from "@/lib/sound";

interface ShellCtx {
  user: SessionUser;
  setUser: (u: SessionUser) => void;
  meta: Meta | null;
  unread: number;
  latest: Notification[];
  refreshNotifications: () => void;
  setCrumb: (label: string | null) => void;
  openSearch: () => void;
  /** Where the minimised companion sits (screen point), so the companion can shrink into it. */
  miniOrigin: () => { x: number; y: number };
}

const Ctx = React.createContext<ShellCtx | null>(null);

export function useShell(): ShellCtx {
  const c = React.useContext(Ctx);
  if (!c) throw new Error("useShell must be used inside AppShell");
  return c;
}

/** Sets the last breadcrumb (e.g. a person's name) while the page is mounted. */
export function useCrumb(label: string | null | undefined) {
  const { setCrumb } = useShell();
  React.useEffect(() => {
    setCrumb(label || null);
    return () => setCrumb(null);
  }, [label, setCrumb]);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = React.useState<SessionUser | null>(null);
  const [collapsed, setCollapsed] = useLocalStorage<boolean>("klx.sidebar.collapsed", true);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [crumb, setCrumb] = React.useState<string | null>(null);
  const [unread, setUnread] = React.useState(0);
  const [latest, setLatest] = React.useState<Notification[]>([]);
  const desktop = useMediaQuery("(min-width: 1024px)");
  // The classic chat page uses the full width: no sidebar (navigation stays one click away in the header).
  const chatPage = pathname === ASSISTANT_PATH || pathname.startsWith(ASSISTANT_PATH + "/");
  const miniLeft = desktop && !chatPage ? (collapsed ? 64 : 256) + 16 : 16;
  const miniOrigin = React.useCallback(() => ({ x: miniLeft + 30, y: window.innerHeight - 46 }), [miniLeft]);

  // Render at once from the cached profile, then confirm with the server: the cookie is the source of truth.
  React.useEffect(() => {
    const s = getSession();
    if (s) setUser(s.user);
    api<SessionUser>("/api/auth/me")
      .then((me) => {
        setSession({ user: me });
        setUser(me);
      })
      .catch(() => {
        if (!s) router.replace("/login");
      });
  }, [router]);

  const meta = useApi<Meta>(user ? "/api/meta" : null);

  // Highest notification id already seen; null until the first load (which never chimes).
  const seenId = React.useRef<number | null>(null);
  const refreshNotifications = React.useCallback(() => {
    api<{ unread: number; items: Notification[] }>("/api/notifications?limit=6")
      .then((r) => {
        const top = r.items.reduce((m, n) => Math.max(m, n.id), 0);
        if (seenId.current !== null && r.items.some((n) => !n.read && n.id > seenId.current!)) playAlertSound();
        seenId.current = Math.max(seenId.current ?? 0, top);
        setUnread(r.unread);
        setLatest(r.items);
      })
      .catch(() => undefined);
  }, []);

  React.useEffect(() => {
    if (!user) return;
    seenId.current = null;
    primeAlertSound();
    refreshNotifications();
    const t = setInterval(refreshNotifications, 20000);
    return () => clearInterval(t);
  }, [user, refreshNotifications]);

  React.useEffect(() => setMobileOpen(false), [pathname]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!user) return null;

  const routeKnown = NAV.some((g) => g.items.some((i) => pathname === i.href || pathname.startsWith(i.href + "/"))) || pathname.startsWith("/notifications");
  const allowed = !routeKnown || !!findNav(pathname, user.role);

  const ctx: ShellCtx = {
    user,
    setUser: (u) => {
      setSession({ user: u });
      setUser(u);
    },
    meta: meta.data,
    unread,
    latest,
    refreshNotifications,
    setCrumb,
    openSearch: () => setSearchOpen(true),
    miniOrigin,
  };

  return (
    <Ctx.Provider value={ctx}>
      <UiModeProvider>
      <CourseDrawerProvider>
      <AssistantProvider user={user}>
      <ClassicFrame>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-[var(--shadow-pop)]">
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        {!chatPage && (
          <aside
            className={`sticky top-0 hidden h-dvh shrink-0 transition-[width] duration-200 lg:block ${collapsed ? "w-16" : "w-64"}`}
            aria-label="Main navigation"
          >
            <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
          </aside>
        )}
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="w-72 border-0 bg-navy p-0" hideClose aria-describedby={undefined}>
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <Sidebar collapsed={false} onToggle={() => setMobileOpen(false)} mobile />
          </SheetContent>
        </Sheet>
        <div className="flex min-w-0 flex-1 flex-col">
          <Header onMenu={() => setMobileOpen(true)} crumb={crumb} menuAlways={chatPage} />
          <main id="main" className="mx-auto w-full max-w-[1600px] flex-1 px-4 pb-16 pt-6 sm:px-6 lg:px-8">
            {allowed ? children : (
              <EmptyState icon={ShieldAlert} title="This page is not part of your role" className="py-24"
                action={<Button variant="primary" onClick={() => router.push(user.role === "Finance" ? "/requests" : "/dashboard")}>Go to your start page</Button>}>
                Your {user.role} session cannot open this page. Access is also enforced by the API, so switching URLs does not widen what you can see.
              </EmptyState>
            )}
          </main>
        </div>
      </div>
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      </ClassicFrame>
      <MascotLayer />
      <MiniCompanion left={miniLeft} />
      </AssistantProvider>
      </CourseDrawerProvider>
      </UiModeProvider>
    </Ctx.Provider>
  );
}

/** The classic layout stays mounted under the mascot layer (keeping its state) but is inert while hidden. */
function ClassicFrame({ children }: { children: React.ReactNode }) {
  const { mode, away } = useUiMode();
  const hidden = mode === "mascot" && !away;
  return <div inert={hidden} aria-hidden={hidden || undefined}>{children}</div>;
}
