"use client";

import { useCallback, useEffect, useState } from "react";
import { API_BASE, frameflowApi, type ArtifactListItem, type LibraryPage } from "@/lib/api";

export const LIBRARY_PAGE_SIZE = 24;

export function useLibraryPage<T>(filterKey: string, fetchPage: (offset: number, signal: AbortSignal) => Promise<LibraryPage<T>>, autoRefresh = false, initialPage = 0) {
  const [position, setPosition] = useState({ key: filterKey, page: initialPage });
  const [revision, setRevision] = useState(0);
  if (position.key !== filterKey) setPosition({ key: filterKey, page: 0 });
  const page = position.key === filterKey ? position.page : 0;
  const key = JSON.stringify([filterKey, page, revision]);
  const [state, setState] = useState<{ key: string; data?: LibraryPage<T>; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    let inFlight = false;
    const load = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const data = await fetchPage(page * LIBRARY_PAGE_SIZE, controller.signal);
        if (!controller.signal.aborted) setState({ key, data });
      } catch (cause) {
        if (!controller.signal.aborted) setState({ key, error: cause instanceof Error ? cause.message : "목록을 불러오지 못했습니다." });
      } finally {
        inFlight = false;
      }
    };
    let timer: number | undefined;
    const start = window.setTimeout(async () => {
      await load();
      if (autoRefresh && !controller.signal.aborted) timer = window.setInterval(() => void load(), 15000);
    }, 200);
    return () => { controller.abort(); window.clearTimeout(start); window.clearInterval(timer); };
  }, [fetchPage, key, page, autoRefresh]);
  const current = state?.key === key ? state : undefined;
  const reload = useCallback(() => setRevision((value) => value + 1), []);
  return {
    data: current?.data,
    error: current?.error,
    loading: !current,
    page: current?.data ? Math.floor(current.data.offset / LIBRARY_PAGE_SIZE) : page,
    setPage: (next: number) => setPosition({ key: filterKey, page: next }),
    reload,
  };
}

// Details must also open when a bookmarked asset is outside the loaded page.
export function useSelectedLibraryAsset(id?: string) {
  const [asset, setAsset] = useState<ArtifactListItem>();
  const [error, setError] = useState<{ id: string; message: string }>();
  useEffect(() => {
    if (!id) return;
    let active = true;
    frameflowApi.getArtifact(id).then((detail) => {
      if (!active) return;
      const metadata = detail.metadata;
      setAsset({
        id: detail.id, created_at: detail.created_at, type: detail.type,
        filename: metadata.filename || metadata.output?.title || `${detail.type} · ${detail.id.slice(0, 10)}`,
        source: metadata.source || (detail.producer_node_run_id || metadata.experiment_id ? "generated" : "artifact"),
        content_type: metadata.storage?.content_type || "application/octet-stream",
        size_bytes: metadata.storage?.size_bytes || 0,
        duration_ms: Number(metadata.duration_ms || 0),
        url: `${API_BASE}/artifacts/${encodeURIComponent(String(metadata.playback_artifact_id || detail.id))}/content`,
      });
      setError(undefined);
    }).catch((cause) => { if (active) setError({ id, message: cause instanceof Error ? cause.message : "자산을 불러오지 못했습니다." }); });
    return () => { active = false; };
  }, [id]);
  return { asset: asset?.id === id ? asset : undefined, error: error && error.id === id ? error.message : undefined };
}
