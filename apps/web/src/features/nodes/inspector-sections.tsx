import { useEffect, useLayoutEffect, useState } from "react";
import Image from "next/image";
import type { Edge } from "@xyflow/react";
import { Unlink2, ZoomIn } from "lucide-react";

import { CostValue } from "@/components/shared/cost-value";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { inputEdges, inputSlots, stepBusy, type StudioFlowNode } from "@/lib/canvas-model";
import { API_BASE, type ExperimentRun, type NodeDefinitionRecord } from "@/lib/api";
import type { PortType } from "@/lib/types";
import { canApplyExperiment } from "./experiment-restore";
import { executionError } from "./execution-error";
import { formatDuration, inputMediaKind, inputThumbnail, type Thumbnail } from "./inspector-values";
import { InputThumbnail } from "./input-thumbnail";

interface NodeProps {
  node: StudioFlowNode;
  definition?: NodeDefinitionRecord;
}

function ConnectedSource({ source, name, media, selectSource }: {
  source: StudioFlowNode;
  name: string;
  media?: Thumbnail;
  selectSource: (id: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    if (!expanded) return;
    // A nested dialog may receive Escape before Radix has switched its active layer.
    const closePreview = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
    };
    window.addEventListener("keydown", closePreview, true);
    return () => window.removeEventListener("keydown", closePreview, true);
  }, [expanded]);
  return <>
    <button type="button" className="input-source" onClick={() => selectSource(source.id)}
      title={`${source.data.label} 노드 선택`} aria-label={`${name} 노드 선택`}>
      {media && <InputThumbnail media={media} onImageError={() => setFailed(true)} />}
      <span className="input-source-name">{name}
        {source.data.status !== "SUCCEEDED" && <small>{media && !failed ? "이전 결과" : "준비 필요"}</small>}
      </span>
    </button>
    {media?.kind === "image" && !failed && <Dialog open={expanded} onOpenChange={setExpanded}>
      <DialogTrigger asChild>
        <button type="button" className="input-zoom" aria-label={`${name} 크게 보기`} title="이미지 크게 보기"><ZoomIn size={16} /></button>
      </DialogTrigger>
      <DialogContent className="input-image-preview" overlayClassName="input-image-backdrop" showCloseButton aria-describedby={undefined}>
        <DialogTitle>{name}</DialogTitle>
        <Image unoptimized src={media.url} alt={name} width={1200} height={900} />
      </DialogContent>
    </Dialog>}
  </>;
}

export function InputConnections({ node, edges, nodes, selectSource, disconnect, locked }: NodeProps & {
  nodes: StudioFlowNode[];
  edges: Edge[];
  selectSource: (id: string) => void;
  disconnect: (id: string, type: PortType, index: number, edgeId?: string) => void;
  locked: boolean;
}) {
  const slots = inputSlots(node).map((slot) => ({ ...slot, mediaKind: inputMediaKind(slot.type), links: inputEdges(node, edges, slot.index) }));
  const render = ({ label, required, index, type, links, multiple, mediaKind }: (typeof slots)[number]) =>
    <div className={`port-contract ${required && !links.length ? "missing-input" : ""}`} key={index}>
      <div className="port-row">
        <strong>{label}</strong>
        <small>{required ? "필수" : "선택"}{multiple ? " · 여러 개" : ""}{links.length ? ` · ${links.length}개 연결` : " · 미연결"}</small>
      </div>
      {links.length > 0 && <details open={links.length < 3 || !!mediaKind}>
      {links.length > 2 ? <summary>{mediaKind === "image" ? "연결된 이미지" : mediaKind === "video" ? "연결된 영상" : "순서 확인 및 연결 해제"}</summary> : <summary className="hidden">연결 목록</summary>}
      {links.map((edge, position) => {
        const source = nodes.find((item) => item.id === edge.source);
        const sourceName = source?.data.kind === "input" && source.data.preview ? source.data.preview : source?.data.label ?? edge.source;
        const name = multiple ? `${position + 1}. ${sourceName}` : sourceName;
        const media = inputThumbnail(type, source?.data, API_BASE);
        return <div className="port-row" key={edge.id}>
          {source ? <ConnectedSource key={media?.url} source={source} name={name} media={media} selectSource={selectSource} />
            : <span>{name}<small> · 찾을 수 없음</small></span>}
          <button type="button" disabled={locked} aria-label={`${label} · ${sourceName} ${position + 1}번 연결 해제`}
            onClick={() => disconnect(node.id, type, index, edge.id)}><Unlink2 size={12} />해제</button>
        </div>;
      })}
      {links.length > 1 && <button className="disconnect-all" disabled={locked} type="button" onClick={() => disconnect(node.id, type, index)}>모두 해제 ({links.length})</button>}
      </details>}
    </div>;
  const shown = slots.filter((slot) => slot.required || slot.links.length);
  const optional = slots.filter((slot) => !slot.required && !slot.links.length);
  if (!slots.length) return null;
  return <section className="inspector-inputs">
    <h3>입력 연결</h3>
    {shown.sort((a, b) => Number(!b.links.length) - Number(!a.links.length)).map(render)}
    {!!optional.length && <details className="inspector-group"><summary>선택 입력 · {optional.length}</summary>{optional.map(render)}</details>}
  </section>;
}

function Duration({ ms }: { ms?: number }) {
  return <span title={ms === undefined ? undefined : `${ms.toLocaleString("ko-KR")} ms`}>{formatDuration(ms)}</span>;
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = Math.floor((now - Date.parse(since)) / 1000);
  return Number.isFinite(seconds) && seconds >= 0 ? <small>요청 후 {formatDuration(seconds * 1000)} 경과</small> : null;
}

export function NodeFailure({ node: { data } }: NodeProps) {
  if (data.status !== "FAILED") return null;
  return <div className="inspector-failure" role="alert">
    <strong>{executionError(data.lastError, data.logs)}</strong>
    {!!data.lastCostSummary?.unresolved_calls && <small>비용이 확정되지 않은 요청이 있습니다. 다시 실행하면 추가 비용이 발생할 수 있습니다.</small>}
  </div>;
}

export function NodeResult({ node }: NodeProps) {
  const data = node.data;
  const busy = stepBusy(data.status);
  const failed = data.status === "FAILED";
  const previous = busy || failed || data.status === "CANCELED" || data.status === "STALE";
  const ms = data.durationMs ?? (data.duration?.match(/^\d+ms$/) ? Number.parseInt(data.duration) : undefined);
  const hasRun = data.executable !== false && (ms !== undefined || data.lastCostSummary || data.lastRunAt || !!data.attemptCount);
  const title = data.executable === false && !busy && !failed ? undefined : data.output?.title || data.preview;
  if (!hasRun && !title && !busy && data.status !== "CANCELED") return null;
  return <section className="inspector-result">
    {busy && <p role="status">{data.status === "RETRY_WAIT" ? "재시도 대기" : data.status === "RUNNING" ? "실행 중" : "실행 대기"}
      {data.runProgress != null && ` · ${data.runProgress}%`}</p>}
    {busy && data.lastRunAt && <Elapsed since={data.lastRunAt} />}
    {data.status === "CANCELED" && <p>실행이 취소됐습니다.</p>}
    {title && <div className="port-row"><span><small>{previous ? "이전 결과" : "결과"}</small><strong>{title}</strong></span>
</div>}
    {hasRun && !busy && data.status !== "WAITING_INPUT" && <div className="runtime-grid">
      <div><small>최근 소요 시간</small><Duration ms={ms} />{!!data.attemptCount && <small>시도 {data.attemptCount}회</small>}</div>
      <div><small>실행 비용</small><CostValue cost={data.lastCostSummary} legacyCost={data.lastCostUsd} /></div>
    </div>}
  </section>;
}

function HistoryPreview({ run }: { run: ExperimentRun }) {
  const out = run.output;
  if (run.status !== "SUCCEEDED" || !out?.kind) return <p>{run.error ? executionError(run.error) : "표시할 결과가 없습니다."}</p>;
  if (out.kind === "video" && out.url) return <video controls preload="metadata" src={out.url} />;
  if (out.kind === "audio" && out.url) return <audio controls preload="none" src={out.url} />;
  if (out.kind === "image" && (out.url || out.images?.[0]?.url)) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={out.url ?? out.images?.[0].url} alt={out.title} />;
  }
  return <p>{out.kind === "text" ? out.text : out.title}</p>;
}

export function NodeHistory({ node, definition, history, error, apply, baseline, locked }: NodeProps & {
  history: ExperimentRun[]; error?: string | null; locked: boolean;
  apply: (run: ExperimentRun) => void; baseline: (id: string) => void;
}) {
  const [preview, setPreview] = useState<string>();
  const logs = node.data.logs ?? [];
  return <>
    {!!logs.length && <details className="inspector-group"><summary>실행 로그 · {logs.length.toLocaleString("ko-KR")}건</summary>
      <div className="step-logs">{logs.map((line, index) => <p key={index}>{line}</p>)}</div>
    </details>}
    {(error || history.length > 0) && <details className="inspector-group experiment-history">
      <summary>최근 실행 이력 · {history.length}건</summary>
      {error && <p role="alert">{error}</p>}
      {history.map((run) => {
        const eligible = canApplyExperiment(node, run, definition);
        const current = node.data.status === "SUCCEEDED" && !node.data.outputEdited && (node.data.lastExperimentId === run.id ||
          (!!run.output_artifact_ids?.length && JSON.stringify(run.output_artifact_ids) === JSON.stringify(node.data.outputArtifactIds)));
        const differences = Object.entries(run.parameters ?? {}).filter(([key, value]) => JSON.stringify(node.data.config?.[key]) !== JSON.stringify(value))
          .map(([key]) => definition?.config_schema.properties[key]?.title ?? key);
        return <article className="experiment-run" key={run.id}>
          <button type="button" className="history-toggle" aria-expanded={preview === run.id} onClick={() => setPreview(preview === run.id ? undefined : run.id)}>
            <span>{run.status} · {new Date(run.created_at).toLocaleString("ko-KR")}</span><strong>{run.model_alias}</strong>
            <span>{current ? "적용됨 · " : ""}{run.cache_hit ? "캐시 · " : ""}<Duration ms={run.duration_ms} /> · {preview === run.id ? "접기" : "기록 보기"}</span>
          </button>
          {preview === run.id && <div className="history-preview">
            <HistoryPreview run={run} />
            <CostValue cost={run.cost_summary} legacyCost={run.cost_usd} />
            <small>{run.execution_mode} · {run.request_hash?.slice(0, 8)}</small>
            {run.model_alias !== node.data.model && <small>현재 모델과 다릅니다.</small>}
            {!!differences.length && <small>다른 설정 · {differences.join(", ")}</small>}
            {eligible && <div className="inspector-presets">
              {run.is_baseline ? <small>비교 기준</small> : <button type="button" disabled={locked} onClick={() => baseline(run.id)}>비교 기준 지정</button>}
              {!current && <Button type="button" size="sm" disabled={locked} onClick={() => apply(run)}>이 결과 적용</Button>}
            </div>}
            {eligible && !current && <small>현재 설정을 유지하고 결과를 교체합니다. 하위 결과는 재실행이 필요합니다.</small>}
          </div>}
        </article>;
      })}
    </details>}
  </>;
}
