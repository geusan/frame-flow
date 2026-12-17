import type { ArtifactDetail, ArtifactListItem } from "@/lib/api";

interface TimedEvent {
  start_ms: number;
  end_ms: number;
  label: string;
  confidence: number;
}

interface ReferenceAction extends TimedEvent {
  subject: string;
  object: string;
  evidence_shot_indices: number[];
}

interface ReferenceShot {
  index: number;
  start_ms: number;
  end_ms: number;
  transition_in: string;
  scene_score: number;
}

interface ReferenceTextTrack {
  track_id: string;
  text: string;
  kind: string;
  start_ms: number;
  end_ms: number;
  confidence: number;
  movement: string;
  positions: Array<{
    timestamp_ms: number;
    bbox: { x: number; y: number; width: number; height: number };
  }>;
}

interface TranscriptSegment {
  index: number;
  start_ms: number;
  end_ms: number;
  text: string;
}

export interface ReferenceManifest {
  schema_version: string;
  source: {
    duration_ms: number;
    width: number;
    height: number;
    fps: string;
    has_audio: boolean;
    content_type: string;
  };
  components: Record<string, string>;
  speech: {
    language_code: string | null;
    text: string;
    segments: TranscriptSegment[];
  };
  audio: {
    music_intervals: TimedEvent[];
    sound_effects: TimedEvent[];
    separation: {
      type: string | null;
      status: string;
      contains_sound_effects_possible: boolean;
    };
  };
  visual: {
    shots: ReferenceShot[];
    actions: ReferenceAction[];
    text_tracks: ReferenceTextTrack[];
  };
  artifacts: Record<string, string>;
  quality: { completeness: string; warnings: string[] };
  provenance: {
    analyzer_revision: string;
    semantic_model: string;
    semantic_provider_request_id: string;
    scene_threshold: number;
  };
}

export interface ReferenceResult {
  source?: ArtifactDetail;
  asset: Pick<ArtifactListItem, "id" | "created_at" | "filename">;
  detail: ArtifactDetail;
  manifest: ReferenceManifest;
}

export type TimelineKind = "shot" | "action" | "text" | "music" | "sfx" | "speech";

export function formatTime(milliseconds: number): string {
  const value = Math.max(0, Math.round(milliseconds));
  const minutes = Math.floor(value / 60_000);
  const seconds = Math.floor(value / 1_000) % 60;
  const tenths = Math.floor(value / 100) % 10;
  return `${minutes}:${String(seconds).padStart(2, "0")}.${tenths}`;
}

export function formatDate(value: string): string {
  return new Date(value).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });
}

export function confidence(value: number): string {
  return `${Math.round(Number(value || 0) * 100)}%`;
}

export function sourceId(detail: ArtifactDetail): string | undefined {
  const id = detail.metadata.source_artifact_id;
  return typeof id === "string" && id ? id : detail.input_artifact_ids[0];
}

function label(value: unknown) {
  return typeof value === "string" && !/^Reference\s*analysis(?:\s*·\s*art_\w+)?$/i.test(value.trim()) ? value.trim() : "";
}

export function resultTitle({ source, manifest, detail, asset }: ReferenceResult) {
  const meta = source?.metadata;
  const file = label(meta?.filename).replace(/\.(mp4|webm|mov|mkv|avi)$/i, "");
  return label(meta?.title) || label(meta?.output?.title) || label(detail.metadata.output?.title)
    || (!/^(original|proxy|video|video by .+)$/i.test(file) && file)
    || label(asset.filename)
    || manifest.visual.text_tracks.filter(t => t.start_ms === 0).map(t => t.text).join(" ").slice(0, 100)
    || manifest.speech.text.slice(0, 100) || file || "Reference analysis";
}

export function resultCreator(result: ReferenceResult) {
  return label(result.source?.metadata.creator);
}

export function resultCounts({ visual, audio }: ReferenceManifest) {
  const count = (n: number, label: string) => n + " " + label + (n === 1 ? "" : "s");
  return [
    count(visual.shots.length, "shot"),
    count(visual.actions.length, "action"),
    count(visual.text_tracks.length, "text"),
    audio.sound_effects.length + " SFX",
  ];
}

export interface Cue {
  kind: TimelineKind;
  start: number;
  end: number;
  label: string;
  note?: string;
}

export const lanes = [
  ["shot", "Shots"], ["action", "Actions"], ["text", "Text"], ["music", "Music"], ["sfx", "SFX"],
] as const;

export function analysisCues(manifest: ReferenceManifest): Cue[] {
  const timed = (item: TimedEvent, kind: TimelineKind): Cue => ({
    kind, start: item.start_ms, end: item.end_ms, label: item.label, note: confidence(item.confidence),
  });
  return [
    ...manifest.visual.shots.map((shot): Cue => ({
      kind: "shot", label: "Shot " + (shot.index + 1), start: shot.start_ms, end: shot.end_ms,
      note: shot.transition_in.replaceAll("_", " ") + " · score " + shot.scene_score.toFixed(3),
    })),
    ...manifest.visual.actions.map((action): Cue => ({
      ...timed(action, "action"),
      note: [[action.subject, action.object].filter(Boolean).join(" → "), confidence(action.confidence),
        action.evidence_shot_indices.length ? "Shots " + action.evidence_shot_indices.map(i => i + 1).join(", ") : ""].filter(Boolean).join(" · "),
    })),
    ...manifest.visual.text_tracks.map((item): Cue => ({
      kind: "text", label: item.text, start: item.start_ms, end: item.end_ms,
      note: [item.kind.replaceAll("_", " "), item.movement, confidence(item.confidence)].filter(Boolean).join(" · "),
    })),
    ...manifest.speech.segments.map((item): Cue => ({
      kind: "speech", start: item.start_ms, end: item.end_ms, label: item.text,
    })),
    ...manifest.audio.music_intervals.map(item => timed(item, "music")),
    ...manifest.audio.sound_effects.map(item => timed(item, "sfx")),
  ].sort((a,b) => a.start - b.start);
}

export function groupCues(cues: Cue[]) {
  const groups = new Map<number, Cue[]>();
  for (const cue of cues) {
    const group = groups.get(cue.start);
    if (group) group.push(cue);
    else groups.set(cue.start, [cue]);
  }
  return Array.from(groups.values());
}

export function activeAt(cue: Cue, time: number) {
  return cue.start <= time && time < cue.end;
}

export function searchResult(result: ReferenceResult, query: string) {
  const term = query.trim().toLocaleLowerCase();
  const { manifest } = result;
  const matches = term ? analysisCues(manifest).filter(cue =>
    (cue.kind === "speech" || cue.kind === "text") && cue.label.toLocaleLowerCase().includes(term)
  ) : [];
  const found = !term || matches.length > 0 || [
    resultTitle(result), resultCreator(result), manifest.speech.text, manifest.provenance.semantic_model,
    manifest.speech.language_code, result.asset.filename,
  ].some(value => value?.toLocaleLowerCase().includes(term));
  return { found, matches };
}

// Sample different changes for a talking-head video even if it contains a single cut.
export function previewTimes(manifest: ReferenceManifest) {
  const duration = manifest.source.duration_ms;
  const shots = manifest.visual.shots;
  const points = shots.length > 1
    ? shots.map(shot => (shot.start_ms + shot.end_ms) / 2)
    : groupCues(analysisCues(manifest).filter(c => c.kind === "text" || c.kind === "action"))
      .map(([cue]) => cue.start + Math.min(300, (cue.end - cue.start) / 2));
  const choices = points.length >= 3 ? [points[0], points[Math.floor(points.length / 2)], points[points.length - 1]]
    : [duration * .12, duration * .5, duration * .85];
  return choices.map(ms => Math.max(0, Math.min(duration - 1, Math.round(ms))));
}
