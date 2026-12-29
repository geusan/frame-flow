"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Director } from "./client";
import { needsRefresh, type Project, type Order } from "./story";

export type Choice = { id: string; name: string };
export const message = (error: unknown) =>
  error instanceof Error ? error.message : "요청을 처리하지 못했습니다.";

export function useProject(api: Director, id: string) {
  const [value, setValue] = useState<Project>();
  const [assets, setAssets] = useState<{ clips: Choice[]; refs: Choice[]; fonts: Choice[] }>({
    clips: [],
    refs: [],
    fonts: [],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const last = useRef<{ key: string; request: string } | null>(null);
  const refresh = useCallback(async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    await api.detail(id, current.signal).then(
      (detail) => {
        if (!current.signal.aborted) setValue(detail);
      },
      (e) => {
        if (!current.signal.aborted) setError(message(e));
      },
    );
  }, [api, id]);
  const loadAssets = useCallback(
    () =>
      api
        .assets()
        .then(setAssets)
        .catch((e) => setError(message(e))),
    [api],
  );
  useEffect(() => {
    void refresh();
    void loadAssets();
    return () => controller.current?.abort();
  }, [refresh, loadAssets]);
  const polling = Boolean(value && needsRefresh(value));
  useEffect(() => {
    if (!polling) return;
    const timer = setInterval(() => {
      if (!lock.current) void refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [refresh, polling]);

  async function act(task: () => Promise<unknown>) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
      await refresh();
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function submit(order: Order) {
    if (!value) return false;
    const key = JSON.stringify([value.revision, order]);
    if (last.current?.key !== key) last.current = { key, request: crypto.randomUUID() };
    await api.order(value, order, last.current.request);
    last.current = null;
    window.dispatchEvent(new Event("frameflow:workspace-changed"));
    return true;
  }
  return {
    api,
    value,
    refresh,
    reload: () => {
      setError("");
      return refresh();
    },
    loadAssets,
    assets,
    busy,
    error,
    act,
    submit,
    locked: busy || !!value?.active_job_id,
  };
}
export type Studio = ReturnType<typeof useProject> & { value: Project };
