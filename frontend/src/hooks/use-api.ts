"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/services/http";

/** GET a JSON resource. Keeps the previous data while a new path loads, so filters do not flash. */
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
  return { data, error, loading, reload, setData };
}

/** Run a mutation with a busy flag and a toast for the outcome. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>, okText?: string | ((r: T) => string), errorPrefix?: string) => {
    setBusy(true);
    try {
      const r = await fn();
      if (okText) toast.success(typeof okText === "function" ? okText(r) : okText);
      return r;
    } catch (e) {
      toast.error(errorPrefix ? `${errorPrefix}: ${(e as Error).message}` : (e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, run };
}

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useMediaQuery(query: string): boolean {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [query]);
  return match;
}

/** State persisted in localStorage (per browser). Falls back to memory when storage is unavailable. */
export function useLocalStorage<T>(key: string | null, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const loaded = useRef<string | null>(null);
  const skipSave = useRef(false);
  useEffect(() => {
    if (!key) return;
    try {
      const raw = window.localStorage.getItem(key);
      setValue(raw ? (JSON.parse(raw) as T) : initial);
    } catch {
      setValue(initial);
    }
    loaded.current = key;
    // The save effect below runs in this same commit with the pre-load value; skipping it keeps
    // that stale value from overwriting what was just read.
    skipSave.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!key || loaded.current !== key) return;
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable or full: keep in memory */
    }
  }, [key, value]);
  return [value, setValue] as const;
}
