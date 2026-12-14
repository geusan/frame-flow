"use client";

import { useEffect, useState } from "react";
import { frameflowApi, type ModelRecord } from "./api";

export function useModelRegistry() {
  const [models, setModels] = useState<ModelRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    frameflowApi.listModels()
      .then((result) => { if (active) setModels(result); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Model loading failed"); });
    return () => { active = false; };
  }, []);

  return { models, error };
}
