"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, FileChartColumnIncreasing, FileJson, Film, Play, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { contentUrl, framePreviewUrl, loadReferenceResult, resultFromOutput } from "@/features/references/analysis-data";
import {
  activeAt, analysisCues, formatDate, formatTime, groupCues, resultCounts, resultCreator, resultTitle, sourceId,
  type Cue, type ReferenceResult, type TimelineKind,
} from "@/features/references/analysis-model";
import { AnalysisTimeline } from "@/features/references/analysis-timeline";
import { AudioCard } from "@/features/references/analysis-audio";
import { AnalysisFrame } from "@/features/references/analysis-frame";

const tabs = [
  ["speech", "Transcript"], ["text", "On-screen text"], ["shot", "Shots"], ["action", "Actions"], ["audio", "Audio"],
] as const;

function tabFor(kind: TimelineKind) {
  return kind === "music" || kind === "sfx" ? "audio" : kind;
}

interface DetailOptions {
  backLabel?: string;
  embedded?: boolean;
  initialTime?: number;
  initialTrack?: "text" | "speech";
  query?: string;
  onBack: () => void;
}

function CuePanel({ result, cues, time, onSeek, query }: {
  result: ReferenceResult;
  cues: Cue[];
  time: number;
  onSeek: (ms: number, cue: Cue) => void;
  query: string;
}) {
  const groups = useMemo(() => groupCues(cues), [cues]);
  const current = groups.findLastIndex(group => group.some(cue => activeAt(cue, time)));
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const panel = list.current?.parentElement;
    const row = list.current?.children[current] as HTMLElement | undefined;
    if (!panel || !row) return;
    const bounds = panel.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (box.top < bounds.top || box.bottom > bounds.bottom) {
      panel.scrollTop += box.top - bounds.top - 12;
    }
  }, [current]);
  const term = query.trim().toLowerCase();
  return <div className="rr-cues" ref={list}>
    {groups.map((group, i) => (
      <div key={group[0].start} className="rr-cue-group" data-current={i === current}>
        {group.map((cue, index) => {
          const match = term ? cue.label.toLowerCase().indexOf(term) : -1;
          return (
            <button key={index} type="button" className="rr-cue" onClick={() => onSeek(cue.start, cue)}
              aria-label={formatTime(cue.start) + " " + cue.label} title={formatTime(cue.start) + " – " + formatTime(cue.end)}
              data-active={activeAt(cue, time)}>
              <time>{index === 0 ? formatTime(cue.start) : ""}</time>
              {cue.kind === "shot" && <span className="rr-shot-frame">
                <AnalysisFrame result={result} at={(cue.start + cue.end) / 2} />
              </span>}
              <span>
                {match < 0 ? cue.label : <>{cue.label.slice(0, match)}<mark>{cue.label.slice(match, match + term.length)}</mark>{cue.label.slice(match + term.length)}</>}
                {cue.note && <small>{cue.kind === "music" || cue.kind === "sfx" ? cue.kind.toUpperCase() + " · " : ""}
                  {cue.note} · {formatTime(cue.end - cue.start)}</small>}
              </span>
            </button>
          );
        })}
      </div>
    ))}
  </div>;
}

function ResultDetail({ result, onBack, backLabel, embedded, initialTime = 0, initialTrack, query = "" }: DetailOptions & { result: ReferenceResult }) {
  const { manifest, detail } = result;
  const id = sourceId(detail);
  const duration = Math.max(1, manifest.source.duration_ms);
  const first = Math.min(duration, Math.max(0, initialTime));
  const [time, setTime] = useState(first);
  const video = useRef<HTMLVideoElement>(null);
  const pending = useRef({ time: first, play: false });
  const [failed, setFailed] = useState(false);
  const [showPoster, setShowPoster] = useState(true);
  const cues = useMemo(() => analysisCues(manifest), [manifest]);
  const byTab = useMemo(() => tabs.map(([key, title]) => ({
    key, title, items: cues.filter(cue => tabFor(cue.kind) === key),
  })), [cues]);
  const [tab, setTab] = useState<string>(() => {
    if (initialTrack && byTab.some(t => t.key === initialTrack && t.items.length)) return initialTrack;
    return byTab.find(t => t.items.length)?.key ?? "speech";
  });
  function applyPosition() {
    const player = video.current;
    if (!player || !player.readyState) return;
    player.currentTime = Math.min(pending.current.time / 1000, player.duration || Infinity);
    if (pending.current.play) void player.play().catch(() => undefined);
  }
  function seek(ms: number, cue?: Cue) {
    if (cue) setTab(tabFor(cue.kind));
    setShowPoster(false);
    pending.current = { time: ms, play: Boolean(cue) };
    setTime(ms);
    applyPosition();
  }
  const metadata = manifest.provenance;
  const canOpenSource = id && result.source && ["Video", "FinalVideo"].includes(result.source.type);
  const poster = canOpenSource && showPoster ? framePreviewUrl(id, first) : undefined;
  return (
    <div className={"view-page ref-detail reference-result-detail" + (embedded ? " reference-result-detail-embedded" : "")}>
      <div className="rr-nav">
        <Button type="button" variant="ghost" onClick={onBack}><ArrowLeft size={15} /> {backLabel}</Button>
        {id && <Button variant="secondary" asChild>
          {canOpenSource ? <Link href={"/asset/videos/" + encodeURIComponent(id)}><Film size={14} /> Open source video</Link>
            : <a href={contentUrl(id)} target="_blank" rel="noreferrer"><Film size={14} /> Open source video</a>}
        </Button>}
        {result.asset.id && <Button variant="secondary" asChild><a href={contentUrl(result.asset.id)} target="_blank" rel="noreferrer"><FileJson size={14} /> Analysis JSON</a></Button>}
      </div>
      <div className="rr-title">
        <h2>{resultTitle(result)}</h2>
        <Badge variant={manifest.quality.completeness === "complete" ? "success" : "warning"}>{manifest.quality.completeness}</Badge>
      </div>
      <p className="rr-meta">{[resultCreator(result), formatDate(result.asset.created_at), manifest.speech.language_code,
        manifest.source.width + " × " + manifest.source.height, formatTime(duration),
        ...resultCounts(manifest)].filter(Boolean).join("  ·  ")}</p>
      <div className="rr-workspace">
        <div className="rr-stage">
          {id && !failed ? <>
            <video ref={video} src={contentUrl(id)} controls={!poster} playsInline preload="auto"
              onLoadedMetadata={applyPosition} onError={() => setFailed(true)}
              onPlay={() => setShowPoster(false)}
              onSeeked={event => setTime(event.currentTarget.currentTime * 1000)}
              onTimeUpdate={event => setTime(event.currentTarget.currentTime * 1000)} />
            {poster && <button type="button" className="rr-poster" aria-label={"Play from " + formatTime(first)}
              onClick={() => {
                setShowPoster(false);
                void video.current?.play().catch(() => undefined);
              }}>
              <Image fill unoptimized alt="" src={poster} onError={() => setShowPoster(false)} />
              <Play size={24} fill="currentColor" />
            </button>}
          </> : <span>Source video unavailable</span>}
        </div>
        <Tabs className="rr-panel" value={tab} onValueChange={setTab}>
          <TabsList className="rr-tabs" aria-label="Analysis tracks">
            {byTab.map(({ key, title, items }) => <TabsTrigger key={key} value={key}>{title} <span>{items.length}</span></TabsTrigger>)}
          </TabsList>
          {byTab.map(({ key, items }) => (
            <TabsContent value={key} key={key} className="rr-panel-body" forceMount={key === "audio" ? true : undefined}>
              {items.length > 0 ? <CuePanel result={result} cues={items} time={time} onSeek={seek} query={query} /> :
                key !== "audio" && <p className="rr-empty">{key === "speech" && manifest.speech.text || "감지된 구간이 없습니다."}</p>}
              {key === "speech" && items.length > 0 && manifest.speech.text &&
                <details className="rr-full"><summary>Full transcript</summary><p>{manifest.speech.text}</p></details>}
              {key === "audio" && <AudioCard manifest={manifest} active={tab === key} />}
            </TabsContent>
          ))}
        </Tabs>
      </div>
      <AnalysisTimeline cues={cues} duration={duration} time={time} onSeek={seek} />
      <details className="rr-info">
        <summary>Analysis details</summary>
        <dl>{Object.entries({
          Model: metadata.semantic_model, Analyzer: metadata.analyzer_revision, "Scene threshold": metadata.scene_threshold,
          Artifact: result.asset.id || "Preview only", Schema: manifest.schema_version, FPS: manifest.source.fps,
        }).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        {manifest.quality.warnings?.map((warning, i) => <p key={i}>{warning}</p>)}
      </details>
    </div>
  );
}

export function ReferenceResultDetail({
  artifactId,
  fallbackTitle = "Reference analysis",
  fallbackText,
  onBack,
  backLabel = "Canvas",
  embedded = true,
  ...options
}: DetailOptions & {
  artifactId?: string;
  fallbackTitle?: string;
  fallbackText?: string;
}) {
  const fallbackResult = useMemo(() => resultFromOutput(fallbackTitle, fallbackText), [fallbackText, fallbackTitle]);
  const [request, setRequest] = useState<{ artifactId: string; result: ReferenceResult | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!artifactId) return;
    let active = true;

    loadReferenceResult(artifactId)
      .then((loaded) => {
        if (!active) return;
        setRequest({ artifactId, result: loaded, error: null });
      })
      .catch((loadError) => {
        if (!active) return;
        setRequest({ artifactId, result: null, error: loadError instanceof Error ? loadError.message : "Reference result loading failed" });
      });

    return () => { active = false; };
  }, [artifactId]);

  const matchingRequest = artifactId && request?.artifactId === artifactId ? request : null;
  const loading = Boolean(artifactId && !matchingRequest);
  const error = matchingRequest?.error ?? null;
  const result = artifactId ? matchingRequest?.result ?? (error ? fallbackResult : null) : fallbackResult;

  if (result) return <ResultDetail key={artifactId} result={result} onBack={onBack} backLabel={backLabel} embedded={embedded} {...options} />;
  return (
    <div className="view-page reference-result-detail rr-state">
      <div className="ref-empty">
        {loading ? <RefreshCw size={20} className="spin" /> : <FileChartColumnIncreasing size={24} />}
        <strong>{loading ? "Loading reference analysis…" : "Analysis result unavailable"}</strong>
        {error && <small>{error}</small>}
        <Button type="button" variant="secondary" onClick={onBack}><ArrowLeft size={14} /> {backLabel}</Button>
      </div>
    </div>
  );
}
