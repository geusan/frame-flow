import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Clapperboard, CloudUpload, ExternalLink, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { VideoPlayer } from "@/components/ui/video-player";
import { frameflowApi, type CanvasRunRecord } from "@/lib/api";
import { useSelectedLibraryAsset } from "@/lib/use-library-page";
import { Reference } from "./discover";
import { videoCreation, type Catalog } from "./generation";
import { message, type Video } from "./model";
import styles from "./youtube.module.css";

const creator = videoCreation(frameflowApi);
const runKey = "frameflow.youtube.run";
const finished = ["SUCCEEDED", "FAILED", "CANCELED", "STALE", "WAITING_INPUT", "BLOCKED"];

export function Generate({ active, reference, remove, onSelect }: {
  active: boolean; reference?: Video; remove: () => void; onSelect: (id: string) => void;
}) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [text, setText] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState("");
  const lock = useRef(false);
  const [run, setRun] = useState<CanvasRunRecord>();
  const [runId, setRunId] = useState("");
  const [pollError, setPollError] = useState("");
  const running = !!runId && (!run || !finished.includes(run.status));
  const output = run?.node_runs.find(node => node.output.kind === "video");
  const result = useSelectedLibraryAsset(run?.status === "SUCCEEDED" ? output?.output_artifact_ids[0] : undefined);

  useEffect(() => {
    if (!active) return;
    let ignore = false;
    creator.load().then(c => {
      if (!ignore) { setCatalog(c); setError(""); }
    }).catch(cause => { if (!ignore) setError(message(cause)); });
    return () => { ignore = true; };
  }, [active, attempt]);

  useEffect(() => {
    const pending = runId || sessionStorage.getItem(runKey) || "";
    if (!pending || (runId && !running)) return;
    let ignore = false;
    let timer: number;
    async function poll() {
      try {
        const updated = await frameflowApi.getCanvasRun(encodeURIComponent(pending));
        if (ignore) return;
        setRunId(updated.id);
        setRun(updated);
        setPollError("");
        if (finished.includes(updated.status)) {
          sessionStorage.removeItem(runKey);
          window.dispatchEvent(new Event("frameflow:workspace-changed"));
        } else timer = window.setTimeout(poll, 2500);
      } catch (cause) {
        if (!ignore) { setRunId(pending); setPollError(message(cause)); }
      }
    }
    void poll();
    return () => { ignore = true; window.clearTimeout(timer); };
  }, [runId, running, attempt]);

  async function start(data: FormData) {
    if (!catalog || lock.current || running || uncertain) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setRun(undefined);
    setRunId("");
    let canvas = "";
    try {
      const created = await creator.start(catalog, {
        text, model: String(data.get("model")), resolution: String(data.get("resolution")),
        aspect: String(data.get("aspect_ratio")), duration: Number(data.get("duration_seconds")),
      }, id => { canvas = id; });
      setRunId(created.id);
      setRun(created);
      if (!finished.includes(created.status)) sessionStorage.setItem(runKey, created.id);
      window.dispatchEvent(new Event("frameflow:workspace-changed"));
    } catch (cause) {
      setError(message(cause));
      if (canvas) setUncertain(canvas);
    } finally { lock.current = false; setBusy(false); }
  }

  return <div className={styles.columns}>
    <form className={styles.panel} onSubmit={event => { event.preventDefault(); void start(new FormData(event.currentTarget)); }}>
      <h2>새 영상 생성</h2>
      {reference && <div className={styles.inspiration}>
        <Reference video={reference} />
        <Button type="button" variant="ghost" size="icon-sm" aria-label="참고 링크 빼기" onClick={remove}><X size={14} /></Button>
      </div>}
      <label>영상 설명
        <Textarea value={text} onChange={e => setText(e.target.value)} rows={6} required
          placeholder="예) 이른 아침, 창가에서 커피를 내리는 손을 클로즈업한 뒤 김이 피어오르는 컵으로 천천히 이동한다."
          maxLength={catalog?.prompt.config_schema.properties.text.maxLength} />
      </label>
      {reference && <small>참고 링크는 이 화면에서만 보입니다. 작성한 설명만 영상 모델에 전달됩니다.</small>}
      {catalog && <>
        <label>생성 모델
          <NativeSelect name="model" defaultValue={catalog.preferred?.value} required>
            {catalog.options.map(m => <option key={m.value} value={m.value} disabled={!m.configured}>{m.label}{!m.configured && " · 설정 필요"}</option>)}
          </NativeSelect>
        </label>
        <div className={styles.settings}>
          {([["aspect_ratio", "화면 비율"], ["resolution", "해상도"], ["duration_seconds", "길이"]] as const).map(([field, label]) =>
            <label key={field}>{label}
              <NativeSelect name={field} defaultValue={String(catalog.fields[field].default)}>
                {catalog.fields[field].enum?.map(v => <option key={v} value={v}>{v}{field === "duration_seconds" && "초"}</option>)}
              </NativeSelect>
            </label>)}
        </div>
        {!catalog.preferred?.configured && <p><Link href="/settings">설정</Link>에서 영상 생성 모델을 연결하세요.</p>}
      </>}
      {error && <p role="alert" className={styles.error}>{error} {!catalog && <Button type="button" variant="secondary" onClick={() => setAttempt(n => n + 1)}>다시 시도</Button>}</p>}
      {uncertain && <p><Link href={`/canvases/${uncertain}`}>저장된 캔버스에서 실행 여부 확인</Link></p>}
      <small>새 캔버스를 저장하고 실행합니다. 모델 사용료가 발생할 수 있습니다.</small>
      <Button className={styles.primary} size="lg" disabled={!text.trim() || !catalog?.preferred?.configured || busy || running || !!uncertain}>
        <Sparkles size={16} />{busy ? "시작 중…" : running ? "생성 중…" : "영상 생성"}
      </Button>
    </form>
    <section className={styles.panel}>
      <div className={styles.heading}>
        <h2>생성 결과</h2>
        {run && <Button size="sm" variant="ghost" asChild><Link href={`/canvases/${run.canvas_id}`}>캔버스 열기 <ExternalLink size={13} /></Link></Button>}
      </div>
      {running || busy ? <div className={styles.empty} role="status">
        <Clapperboard size={28} /><strong>영상을 만들고 있습니다</strong>
        <progress value={run?.progress ?? 0} max={100} />{run?.progress ?? 0}%
        {pollError && <><p role="alert">{pollError}</p><Button variant="secondary" onClick={() => setAttempt(n => n + 1)}>상태 다시 확인</Button>
          <Button variant="ghost" onClick={() => { sessionStorage.removeItem(runKey); setRunId(""); setRun(undefined); setPollError(""); }}>상태 확인 중지</Button></>}
      </div> : run?.status === "SUCCEEDED" ? <>
        {result.asset ? <>
          <div className={styles.player}>{active && <VideoPlayer src={result.asset.url} mimeType={result.asset.content_type} />}</div>
          <Button className={styles.primary} onClick={() => onSelect(result.asset!.id)}><CloudUpload size={16} />이 영상 업로드 준비</Button>
        </> : <p>{result.error || (output ? "영상을 불러오는 중…" : "캔버스에서 생성 결과를 확인하세요.")}</p>}
      </> : run ? <p role="alert" className={styles.error}>{run.node_runs.find(node => node.error)?.error || "실행이 중단되었습니다. 캔버스에서 확인하세요."}</p>
        : <div className={styles.empty}><Clapperboard size={32} /><strong>생성한 영상은 여기에 표시됩니다.</strong><p>미리 본 뒤 업로드할 수 있습니다.</p></div>}
    </section>
  </div>;
}
