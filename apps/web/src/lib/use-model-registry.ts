"use client";

import { useEffect, useState } from "react";
import { frameflowApi, type ModelRecord } from "./api";

export function useModelRegistry() {
  const [models, setModels] = useState<ModelRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let revision = 0;
    const refresh = async () => {
      const request = ++revision;
      try {
        const result = await frameflowApi.listModels();
        if (revision !== request) return;
        setModels(result);
        setError(null);
      } catch (cause) {
        if (revision !== request) return;
        setModels([]);
        setError(cause instanceof Error ? cause.message : "Model loading failed");
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => { revision++; window.removeEventListener("focus", refresh); };
  }, []);

  return { models, error };
}
