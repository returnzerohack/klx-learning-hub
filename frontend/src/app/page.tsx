"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { api, getSession, setSession } from "@/services/http";
import type { SessionUser } from "@/types/api";

export const homeFor = (u: SessionUser | null | undefined) => (u?.role === "Finance" ? "/requests" : "/dashboard");

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    const cached = getSession();
    if (cached) {
      router.replace(homeFor(cached.user));
      return;
    }
    api<SessionUser>("/api/auth/me")
      .then((me) => {
        setSession({ user: me });
        router.replace(homeFor(me));
      })
      .catch(() => router.replace("/login"));
  }, [router]);
  return null;
}
