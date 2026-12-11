"use client";

import { useCallback, useEffect, useState } from "react";
import { api, getSession, SessionUser } from "./api";

export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    api<T>(path)
      .then((d) => alive && setData(d))
      .catch((e: Error) => alive && setError(e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [path, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload };
}

export function useSession(): SessionUser | null {
  const [user, setUser] = useState<SessionUser | null>(null);
  useEffect(() => {
    setUser(getSession()?.user ?? null);
  }, []);
  return user;
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>, okText?: string | ((r: T) => string)) => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await fn();
      if (okText) setMessage({ kind: "ok", text: typeof okText === "function" ? okText(r) : okText });
      return r;
    } catch (e) {
      setMessage({ kind: "error", text: (e as Error).message });
      return null;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, message, run, setMessage };
}
