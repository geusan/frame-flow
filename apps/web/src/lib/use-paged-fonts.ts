"use client";

import { useCallback, useEffect, useState } from "react";
import { frameflowApi, type FontFacets, type FontPage, type FontPageQuery } from "@/lib/api";

export function usePagedFonts(options: FontPageQuery, enabled = true) {
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify({ options, retry });
  const [state, setState] = useState<{ key: string; data?: FontPage; error?: string } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { options: query } = JSON.parse(key) as { options: FontPageQuery };
    const timer = window.setTimeout(() => {
      frameflowApi.fontPage(query, controller.signal)
        .then((data) => { if (!controller.signal.aborted) setState({ key, data }); })
        .catch((cause: unknown) => { if (!controller.signal.aborted) setState({ key, error: cause instanceof Error ? cause.message : "폰트 목록을 불러오지 못했습니다." }); });
    }, query.q ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, enabled]);
  const current = enabled && state?.key === key ? state : null;
  const reload = useCallback(() => setRetry((value) => value + 1), []);
  return { data: current?.data, error: current?.error, loading: enabled && !current, reload };
}

export function useFontFacets(includeRetired = false, enabled = true) {
  const [retry, setRetry] = useState(0);
  const key = `${includeRetired}:${retry}`;
  const [state, setState] = useState<{ key: string; data?: FontFacets; error?: string } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    frameflowApi.fontFacets(includeRetired, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setState({ key, data }); })
      .catch((cause: unknown) => { if (!controller.signal.aborted) setState({ key, error: cause instanceof Error ? cause.message : "폰트 분류를 불러오지 못했습니다." }); });
    return () => controller.abort();
  }, [key, includeRetired, enabled]);
  const reload = useCallback(() => setRetry((value) => value + 1), []);
  return { data: enabled && state?.key === key ? state.data : undefined, error: state?.key === key ? state.error : undefined, reload };
}
