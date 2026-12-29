import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowUpRight, ClipboardCheck, ImagePlus, PanelsTopLeft } from "lucide-react";
import type { View } from "@/components/characters/library-model";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { ReviewReport } from "./review-report";
import { runFailure } from "@/features/nodes/execution-error";
import { frameflowApi, type CanvasRunRecord, type PoseFile } from "@/lib/api";
import {
  matchesReview, poseCriteria, reviewInstructions, savePoseReview, savePoseScene,
  type PoseCatalog, type PoseJob, type SavedPose,
} from "./pose-scene";

type Props = {
  name: string; catalog?: PoseCatalog; focus: string;
  storageKey: string; onBusy: (value: boolean) => void;
} & ({
  existing?: undefined; photo?: View; criteria: string; aspect: string; disabled: boolean;
  scene: string; onScene: (value: string) => void; savePreview: () => Promise<PoseFile>;
} | {
  existing: SavedPose; previous?: PoseJob;
});

function restore(key: string): PoseJob | undefined {
  try {
    const job = JSON.parse(sessionStorage.getItem(key) ?? "null");
    const valid = (id: unknown) => typeof id === "string" && /^[\w-]+$/.test(id);
    if (job && valid(job.canvasId) && valid(job.target) && (!job.reviewTarget || valid(job.reviewTarget)) && (!job.runId || valid(job.runId))) return job;
  } catch { /* Tracking still works in memory. */ }
}

const finished = (run?: CanvasRunRecord) => run && ["SUCCEEDED", "FAILED", "CANCELED", "CANCELLED"].includes(run.status);

export function PoseGeneration(props: Props) {
  const { name, catalog, storageKey, onBusy, existing } = props;
  const [autoReview, setAutoReview] = useState(false);
  const [focus, setFocus] = useState<string>();
  const [custom, setCustom] = useState<string>();
  const includeReview = !!existing || autoReview;
  const criteria = existing ? existing.criteria : poseCriteria(props.criteria, props.scene);
  const instructions = reviewInstructions(custom ?? catalog?.reviewPrompt ?? "", criteria, focus ?? props.focus);
  const reviewer = catalog?.reviewer;
  const [alias, setAlias] = useState(() => {
    try { return sessionStorage.getItem(storageKey + ":model") ?? ""; }
    catch { return ""; }
  });
  const [job, setJob] = useState(() => restore(storageKey) ?? (props.existing ? props.previous : undefined));
  const [record, setRecord] = useState<CanvasRunRecord>();
  const [error, setError] = useState("");
  const [interrupted, setInterrupted] = useState(false);
  const [phase, setPhase] = useState("");
  const submitting = useRef(false);
  const model = alias ? catalog?.options.find(item => item.value === alias) : catalog?.preferred;
  const run = record?.id === job?.runId ? record : undefined;
  const pending = !!job?.runId && !finished(run);
  const failure = runFailure(run);
  const result = run?.node_runs.find(item => item.canvas_node_id === job?.target)?.output.url;
  const review = job?.reviewTarget && run?.node_runs.find(item => item.canvas_node_id === job.reviewTarget);
  const report = review && review.output.text;
  const reviewing = !!job?.reviewTarget && (!!existing || !!result);
  const locked = !!phase || pending || !!job?.uncertain || !catalog
    || (!existing && (props.disabled || !props.photo || !model?.configured))
    || (includeReview && (!catalog?.reviewPrompt || !(custom ?? catalog?.reviewPrompt)?.trim() || instructions.length > 12000));
  const cannotRun = locked || (includeReview && !reviewer?.configured);

  function track(value?: PoseJob) {
    setJob(value);
    setInterrupted(false);
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
    } catch { /* Browser storage can be disabled. */ }
  }
  useEffect(() => {
    if (!job?.runId) return;
    const id = job.runId;
    let active = true;
    let timer: number;
    const poll = async () => {
      try {
        const status = await frameflowApi.getCanvasRun(id);
        if (!active) return;
        if (status.canvas_id !== job.canvasId) throw new Error();
        if (existing && job.reviewTarget && status.status === "SUCCEEDED" && !matchesReview(status, job.reviewTarget, existing)) {
          setError("이전 검수의 참조 이미지가 다릅니다. 실행 캔버스에서 확인하세요.");
          setInterrupted(true);
          return;
        }
        setInterrupted(false);
        setRecord(status);
        if (finished(status)) { window.dispatchEvent(new Event("frameflow:workspace-changed")); return; }
      } catch { if (active) setInterrupted(true); }
      if (active) timer = window.setTimeout(poll, 3000);
    };
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [job, existing]);

  async function submit(generate: boolean) {
    if (submitting.current || !catalog || (generate ? cannotRun : locked)) return;
    if (!existing && (!model || !props.photo)) return;
    submitting.current = true;
    onBusy(true);
    setError("");
    setPhase(existing ? "검수 준비 중…" : "포즈 저장 중…");
    try {
      const saved = existing
        ? await savePoseReview(frameflowApi, catalog, name, existing, instructions)
        : await savePoseScene(frameflowApi, catalog, {
          name, criteria: props.criteria, scene: props.scene, photo: props.photo!, model: model!,
          aspect: props.aspect, preview: await props.savePreview(), review: autoReview ? instructions : undefined,
        });
      const draft = { canvasId: saved.canvasId, target: saved.target, reviewTarget: saved.reviewTarget };
      track({ ...draft, uncertain: generate });
      window.dispatchEvent(new Event("frameflow:workspace-changed"));
      if (generate) {
        setPhase(existing ? "검수 요청 중…" : "생성 요청 중…");
        const next = await frameflowApi.createCanvasRun({
          canvas_id: saved.canvasId, canvas_revision: saved.revision, name: saved.title,
        });
        track({ ...draft, runId: next.id });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "요청을 처리하지 못했습니다.");
    } finally {
      submitting.current = false;
      setPhase("");
      onBusy(false);
    }
  }

  return <section className="pose-generation" aria-label="포즈 이미지 생성">
    {!props.existing && <>
    <div className="pose-identity">
      {props.photo && <Image width={38} height={44} src={props.photo.url} unoptimized alt="외형 참조" />}
      <div><strong>{name}</strong><p>{props.photo ? "마네킹의 자세와 구도에 이 외형을 적용합니다." : "외형을 참조할 캐릭터 사진이 없습니다."}</p></div>
    </div>
    <label>장면과 연출
      <Textarea value={props.scene} maxLength={1500} rows={2} onChange={event => props.onScene(event.target.value)}
        placeholder="예) 카페 창가에서 두 손으로 펼친 책을 읽는 모습" />
    </label>
    <label className="pose-model">이미지 모델
      <NativeSelect disabled={!!phase} value={model?.value ?? ""} onChange={e => {
        setAlias(e.target.value);
        try { sessionStorage.setItem(storageKey + ":model", e.target.value); } catch { /* Optional. */ }
      }}>
        {!model && <option value="">{catalog ? "모델을 선택하세요" : "불러오는 중…"}</option>}
        {catalog?.options.map(item => <option key={item.value} value={item.value} disabled={!item.configured}>
          {item.label}{!item.configured && " · 설정 필요"}
        </option>)}
      </NativeSelect>
    </label>
    {catalog && !catalog.options.length && <p role="alert">사용할 수 있는 이미지 모델이 없습니다.</p>}
    {model && !model.configured && <p role="alert">설정에서 이미지 생성 서비스를 연결하세요.</p>}
    <label className="pose-review-toggle">
      <input type="checkbox" checked={autoReview} disabled={!!phase || pending}
        onChange={e => setAutoReview(e.target.checked)} />생성 후 자동 검수
    </label>
    </>}
    {includeReview && <>
      <label>중점 검수 사항
        <Textarea rows={2} maxLength={1000} value={focus ?? props.focus} onChange={e => setFocus(e.target.value)}
          placeholder="예) 손목과 책의 접촉, 인물 기준 왼쪽 눈 아래 점" />
      </label>
      <details className="pose-review-details">
        <summary>검수 프롬프트 및 기준</summary>
        <Textarea aria-label="검수 프롬프트" rows={7} maxLength={7000}
          value={custom ?? catalog?.reviewPrompt ?? ""} onChange={e => setCustom(e.target.value)} />
        <p>{criteria}</p>
        <Button variant="secondary" size="sm" onClick={() => setCustom(undefined)}>기본 프롬프트 복원</Button>
      </details>
      {catalog && !reviewer?.configured && <p role="alert">검수 모델을 사용할 수 없습니다. 서비스 설정을 확인하세요.</p>}
      {instructions.length > 12000 && <p role="alert">검수 기준을 포함해 12,000자 이내로 줄여 주세요.</p>}
    </>}
    <p>{existing ? "저장된 실행의 세 이미지를 사용합니다. 이미지를 다시 생성하지 않습니다. "
      : "새 캔버스에 이미지 한 장을 생성합니다. 손 위치와 관절 각도는 달라질 수 있습니다. "}
      {includeReview && `검수 시 결과·마네킹·외형 사진을 OpenAI ${reviewer?.label ?? ""}에 전송합니다. `}
      실행 시 비용이 발생할 수 있습니다.</p>
    {error && <p role="alert" className="mannequin-warning">{error}</p>}
    {job && !phase && <div className="pose-job">
      <a target="_blank" rel="noreferrer" href={`/canvases/${encodeURIComponent(job.canvasId)}`}>
        {job.runId ? "실행 캔버스 열기" : "저장한 캔버스 열기"} <ArrowUpRight size={14} />
      </a>
      <span role="status">{job.uncertain ? "실행 여부를 캔버스에서 확인하세요. 다시 요청하면 중복 과금될 수 있습니다."
        : interrupted ? "실행 상태를 확인하고 있습니다." : pending ? `${reviewing ? "검수" : "생성"} 중 ${run?.progress ?? 0}%`
        : failure ? (review && review.status === "FAILED" ? "검수 실패 · " : "") + failure.message
        : run?.status === "SUCCEEDED" ? job.reviewTarget ? "검수 완료" : "생성 완료"
        : job.runId ? "실행 취소" : "초안 저장 완료"}</span>
      {(job.uncertain || interrupted) && <Button size="sm" variant="secondary" onClick={() => track()}>확인 후 추적 종료</Button>}
      {!existing && result && <a href={result} target="_blank" rel="noreferrer"><Image alt="포즈 이미지 생성 결과" src={result} width={320} height={360} unoptimized /></a>}
      {report && run && job.reviewTarget && <ReviewReport text={report} run={run} target={job.reviewTarget} />}
    </div>}
    <div className="pose-actions">
      <Button variant="secondary" disabled={locked} onClick={() => submit(false)}><PanelsTopLeft size={15} />초안 저장</Button>
      <Button variant="lime" disabled={cannotRun} onClick={() => submit(true)}>
        {includeReview ? <ClipboardCheck size={15} /> : <ImagePlus size={15} />}
        {phase || (pending ? reviewing ? "검수 중…" : "생성 중…" : existing ? report ? "다시 검수" : "검수만 실행"
          : autoReview ? "이미지 생성 및 검수" : "이 포즈로 이미지 생성")}
      </Button>
    </div>
  </section>;
}
