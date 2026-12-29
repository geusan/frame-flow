import Image from "next/image";
import { useContext, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { StudioCanvases } from "@/components/studio-shell";
import type { View } from "@/components/characters/library-model";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { frameflowApi } from "@/lib/api";
import { poseHistory, previousReview, savedPose, type PoseCatalog, type SavedPose } from "./pose-scene";
import { PoseGeneration } from "./pose-generation";

function Comparison({ saved }: { saved: SavedPose }) {
  const [mode, setMode] = useState("결과");
  const [opacity, setOpacity] = useState(45);
  const { pose, appearance, result } = saved.sources;
  const image = mode === "외형" ? appearance : mode === "마네킹" ? pose : result;
  return <section className="mannequin-stage pose-stage pose-compare" aria-label="검수 이미지 비교">
    <div className="mannequin-presets" role="group" aria-label="비교 방식">
      {["결과", "마네킹", "겹쳐 보기", "외형"].map(label =>
        <Button key={label} variant="ghost" size="sm" aria-pressed={mode === label} onClick={() => setMode(label)}>{label}</Button>)}
    </div>
    <div className="pose-compare-image">
      <Image src={image.url} alt={mode === "겹쳐 보기" ? "생성 결과" : mode} fill unoptimized />
      {mode === "겹쳐 보기" && <Image src={pose.url} alt="마네킹 포즈" fill unoptimized style={{ opacity: opacity / 100 }} />}
    </div>
    {mode === "겹쳐 보기" && <label>마네킹 불투명도
      <input type="range" min={0} max={100} value={opacity} onChange={e => setOpacity(e.target.valueAsNumber)} />
      <output>{opacity}%</output>
    </label>}
  </section>;
}

type Props = {
  name: string; photos: View[]; catalog?: PoseCatalog; focus: string;
  onBack: () => void; onBusy: (value: boolean) => void;
};

export function ExistingPoseReview({ name, photos, catalog, focus, onBack, onBusy }: Props) {
  const canvases = useContext(StudioCanvases);
  const history = poseHistory(canvases ?? [], photos);
  const [choice, setChoice] = useState("");
  const id = choice || history[0]?.id;
  const [snapshot, setSnapshot] = useState<SavedPose>();
  const [error, setError] = useState<{ id: string; message: string }>();
  const [busy, setBusy] = useState(false);
  const current = snapshot?.runId === id ? snapshot : undefined;

  useEffect(() => {
    if (!id) return;
    let active = true;
    frameflowApi.getCanvasRun(id).then(run => {
      if (active) { setSnapshot(savedPose(run, photos)); setError(undefined); }
    }).catch(err => {
      if (active) setError({ id, message: err instanceof Error ? err.message : "실행을 불러오지 못했습니다." });
    });
    return () => { active = false; };
  }, [id, photos]);

  return <div className="mannequin-layout pose-layout">
    {current ? <Comparison key={id} saved={current} /> : <div className="mannequin-stage pose-stage" />}
    <section className="mannequin-editor pose-editor pose-review-panel" aria-label="기존 결과 검수">
      <div className="flex items-center justify-between gap-2">
        <h3>기존 결과 검수</h3>
        <Button variant="secondary" size="sm" disabled={busy} onClick={onBack}><ArrowLeft size={14} />포즈 편집</Button>
      </div>
      {canvases === null ? <p role="alert">캔버스를 불러오지 못했습니다.</p>
        : !canvases ? <p role="status">이전 결과를 찾고 있습니다…</p>
        : !history.length ? <p>이 룩으로 생성한 포즈 이미지가 없습니다. 포즈 편집에서 장면을 먼저 생성하세요.</p>
        : <>
          <NativeSelect aria-label="검수할 실행" disabled={busy} value={id} onChange={e => setChoice(e.target.value)}>
            {history.map(item => <option key={item.id} value={item.id}>
              {item.name} · {new Date(item.created).toLocaleString("ko-KR")}
            </option>)}
          </NativeSelect>
          {error?.id === id ? <p role="alert">{error?.message}</p> : !current ? <p role="status">검수 자료를 불러오는 중…</p> :
            <PoseGeneration key={id} name={name} existing={current} previous={previousReview(canvases, current)}
              catalog={catalog} focus={focus} storageKey={"frameflow:pose:review:" + id}
              onBusy={value => { setBusy(value); onBusy(value); }} />}
        </>}
    </section>
  </div>;
}
