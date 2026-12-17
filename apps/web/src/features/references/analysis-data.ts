import { API_BASE, frameflowApi, type ArtifactDetail } from "@/lib/api";
import { sourceId, type ReferenceManifest, type ReferenceResult } from "./analysis-model";

function parseManifestValue(value: unknown): ReferenceManifest | null {
  if (!value || typeof value !== "object" || !("schema_version" in value)) return null;
  if (value.schema_version !== "reference.decomposition.v1") return null;
  const manifest = value as ReferenceManifest;
  const { source, speech, visual, audio, quality, provenance, artifacts } = manifest;
  if (!Number.isFinite(source?.duration_ms) || !quality || !provenance || !artifacts || !audio?.separation ||
      typeof speech?.text !== "string" || !Array.isArray(speech.segments) ||
      !Array.isArray(visual?.shots) || !Array.isArray(visual.actions) || !Array.isArray(visual.text_tracks) ||
      !Array.isArray(audio.music_intervals) || !Array.isArray(audio.sound_effects)) return null;
  return manifest;
}

function parseManifest(detail: ArtifactDetail): ReferenceManifest | null {
  const text = detail.metadata.output?.text;
  if (!text) return null;
  try {
    return parseManifestValue(JSON.parse(text));
  } catch {
    return null;
  }
}

function resultFromDetail(detail: ArtifactDetail, manifest = parseManifest(detail)): ReferenceResult | null {
  if (!manifest) return null;
  return {
    asset: {
      id: detail.id,
      created_at: detail.created_at,
      filename: detail.metadata.filename ?? detail.metadata.output?.title ?? `Reference analysis · ${detail.id.slice(0, 10)}`,
    },
    detail,
    manifest,
  };
}

// Keep recently opened analyses for list/detail navigation. A manual refresh
// always re-reads metadata, including the source title.
const recent = new Map<string, { result: ReferenceResult; loaded: number }>();

export async function loadReferenceResult(artifactId: string, refresh = false): Promise<ReferenceResult> {
  const previous = recent.get(artifactId);
  if (!refresh && previous && Date.now() - previous.loaded < 60_000) return previous.result;
  const detail = await frameflowApi.getArtifact(artifactId);
  const id = sourceId(detail);
  const source = id ? frameflowApi.getArtifact(id).catch(() => undefined) : undefined;
  // Older results embedded their JSON in metadata; current artifacts store it as content.
  const manifest = parseManifest(detail) ?? parseManifestValue(await frameflowApi.getArtifactJson(artifactId));
  const result = resultFromDetail(detail, manifest);
  if (!result) throw new Error("Reference analysis result could not be parsed.");
  // Deleted or inaccessible media must not hide a readable analysis.
  result.source = await source;
  recent.delete(artifactId);
  if (recent.size >= 64) recent.delete(recent.keys().next().value!);
  recent.set(artifactId, { result, loaded: Date.now() });
  return result;
}

export function resultFromOutput(title: string, text?: string): ReferenceResult | null {
  if (!text) return null;
  const detail: ArtifactDetail = {
    id: "",
    created_at: new Date().toISOString(),
    type: "ReferenceAnalysis",
    uri: "",
    sha256: "",
    input_artifact_ids: [],
    metadata: { output: { kind: "json", title, text } },
  };
  return resultFromDetail(detail);
}

export function contentUrl(artifactId: string): string {
  return `${API_BASE}/artifacts/${encodeURIComponent(artifactId)}/content`;
}

export function framePreviewUrl(artifactId: string, timestampMs: number): string {
  const query = new URLSearchParams({ timestamp_ms: String(Math.max(0, Math.round(timestampMs))) });
  return `${API_BASE}/artifacts/${encodeURIComponent(artifactId)}/frame-preview?${query}`;
}

export async function fetchReferenceResults(signal: AbortSignal, refresh: boolean) {
  const assets = await frameflowApi.listAllArtifacts(["ReferenceAnalysis"]);
  const results: ReferenceResult[] = [];
  let next = 0;
  async function worker() {
    while (!signal.aborted && next < assets.length) {
      const asset = assets[next++];
      const result = await loadReferenceResult(asset.id, refresh).catch(() => null);
      if (result) results.push({ ...result, asset });
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, assets.length) }, worker));
  return { results, missing: assets.length - results.length };
}
