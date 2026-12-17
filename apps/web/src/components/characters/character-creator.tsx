import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Images, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { frameflowApi, type CanvasRunRecord, type CharacterRecord } from "@/lib/api";
import { runFailure } from "@/features/nodes/execution-error";
import { CreationForm, type CreationJob, type CreationSeed } from "./creation-form";
import { viewLabel, type View } from "./library-model";

const storageKey = "frameflow:character-creation:v1";

function restoredJob(): CreationJob | undefined {
  try {
    const job = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
    if (job && ["avatar", "scenes"].includes(job.mode) && Array.isArray(job.targets)
      && job.targets.length > 0 && job.targets.length <= 4
      && [job.canvasId, job.runId, ...job.targets].every(id => typeof id === "string" && /^[\w-]+$/.test(id))) return job;
  } catch { /* Browser storage can be disabled. */ }
}

function finished(run?: CanvasRunRecord) {
  return !!run && ["SUCCEEDED", "FAILED", "CANCELED", "CANCELLED"].includes(run.status);
}

type Props = {
  characters: CharacterRecord[];
  onRefresh: (characters: CharacterRecord[]) => void;
  onOpenCharacter: (id: string) => void;
};

export function CharacterCreator({ characters, onRefresh, onOpenCharacter }: Props) {
  const [seed, setSeed] = useState<CreationSeed>();
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState(restoredJob);
  const [run, setRun] = useState<CanvasRunRecord>();
  const [interrupted, setInterrupted] = useState(false);
  const done = finished(run);
  const avatar = job?.mode === "avatar";

  function track(next?: CreationJob) {
    setJob(next);
    setRun(undefined);
    setInterrupted(false);
    try {
      if (next) sessionStorage.setItem(storageKey, JSON.stringify(next));
      else sessionStorage.removeItem(storageKey);
    } catch { /* The current page still tracks the run in memory. */ }
  }

  useEffect(() => {
    if (!job) return;
    let active = true;
    let timer: number;
    const poll = async () => {
      try {
        const record = await frameflowApi.getCanvasRun(job.runId);
        if (!active) return;
        if (record.canvas_id !== job.canvasId) throw new Error("캔버스가 일치하지 않습니다.");
        if (finished(record)) {
          if (job.mode === "avatar" && record.status === "SUCCEEDED") {
            const updated = await frameflowApi.listCharacters();
            if (!active) return;
            onRefresh(updated);
          }
          window.dispatchEvent(new Event("frameflow:workspace-changed"));
        }
        setInterrupted(false);
        setRun(record);
        if (finished(record)) return;
      } catch {
        if (active) setInterrupted(true);
      }
      if (active) timer = window.setTimeout(poll, 3000);
    };
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [job, onRefresh]);

  const targets = job?.targets.map(id => run?.node_runs.find(n => n.canvas_node_id === id)) ?? [];
  const character = avatar && characters.find(c => c.id === (targets[0]?.output.characterId ?? targets[0]?.output_artifact_ids[0]));
  const images: View[] = avatar ? (character ? character.images : []) : targets.flatMap((node, index) =>
    node?.output.url && node.output_artifact_ids[0] ? [{
      artifact_id: node.output_artifact_ids[0], url: node.output.url, role: `장면 ${index + 1}`,
    }] : []);
  const failure = runFailure(run);
  const progress = avatar ? targets[0]?.progress : run?.progress;
  const currentShot = avatar && targets[0]?.logs.filter(log => log.includes("아바타 ")).at(-1);
  const status = interrupted ? "진행 상황을 다시 확인하고 있습니다."
    : !done ? currentShot || (avatar ? "아바타 생성 준비 중" : `자유 장면 ${images.length}/${targets.length}장 완료`)
    : run?.status === "SUCCEEDED" ? `${avatar ? "기본 아바타" : "자유 장면"} ${images.length}장 생성 완료`
    : run?.status === "FAILED" ? "이미지 생성 실패" : "이미지 생성 취소됨";

  function reset(next?: CreationSeed) {
    track(undefined);
    setSeed(next);
  }

  return <Dialog open={!!seed} onOpenChange={open => {
    if (!busy && !open) setSeed(undefined);
  }}>
    <Button variant="lime" aria-haspopup="dialog" onClick={() => setSeed({})}>
      {job ? <Images size={16} /> : <Plus size={16} />}
      {!job ? "새 캐릭터" : failure ? "생성 오류 보기" : done ? "생성 결과 보기" : interrupted ? "진행 확인" : `생성 중 ${progress ?? 0}%`}
    </Button>
    <DialogContent className="character-create" showCloseButton={!busy}>
      <DialogHeader>
        <DialogTitle>{job ? status : "새 캐릭터"}</DialogTitle>
        <DialogDescription>{!job ? "참고할 사진이나 그림을 선택해 여러 각도의 아바타나 원하는 장면을 만드세요."
          : !done ? "창을 닫아도 생성이 계속됩니다. 캐릭터 탭에서 진행 상황을 다시 볼 수 있어요."
          : run?.status !== "SUCCEEDED" ? "저장한 캔버스에서 각 단계의 실행 내역을 확인하세요."
          : avatar ? "캐릭터 목록에서 각 사진과 외형을 관리할 수 있습니다." : "결과를 기준 이미지로 선택해 새 아바타를 만들 수 있습니다."}</DialogDescription>
      </DialogHeader>
      {seed && !job && <CreationForm seed={seed} characters={characters} onStart={track} busy={busy} setBusy={setBusy} />}
      {job && <div className="creation-body">
        <div className="creation-results">
          {!done && <progress aria-label="이미지 생성 진행률" max={100} value={progress ?? 0} />}
          {failure && <p className="creation-error" role="alert">
            {!avatar && <strong>{failure.label} · </strong>}{failure.message}
            {!!run?.cost_summary?.unresolved_calls && <><br />다시 실행하면 추가 비용이 발생할 수 있습니다.</>}
          </p>}
          {images.length > 0 && <div>{images.map((photo, i) => <figure key={i}>
            <a href={photo.url} target="_blank" rel="noreferrer">
              <Image alt={viewLabel(photo)} src={photo.url} width={400} height={480} unoptimized />
            </a>
            <figcaption>{viewLabel(photo)}</figcaption>
            {!avatar && done && <Button size="sm" variant="secondary" onClick={() => reset({ photo })}>아바타로 사용</Button>}
          </figure>)}</div>}
        </div>
        <footer>
          <Button variant="ghost" asChild><Link href={`/canvases/${encodeURIComponent(job.canvasId)}`}>캔버스 열기</Link></Button>
          {(done || interrupted) && <Button variant="secondary" onClick={() => reset({})}>{done ? "새로 만들기" : "상태 추적 종료"}</Button>}
          {character && <Button variant="lime" onClick={() => { reset(); onOpenCharacter(character.id); }}>캐릭터 열기</Button>}
          {!done && <Button variant="secondary" onClick={() => setSeed(undefined)}>닫기</Button>}
        </footer>
      </div>}
    </DialogContent>
  </Dialog>;
}
