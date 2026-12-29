"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Download, Minus, Plus, RotateCcw, Ruler } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { editableProfile, measurements, profileChanges, type ProfileEdits } from "@/components/characters/profile-prompts";
import type { CharacterProfile } from "@/lib/api";
import { fitDimensions, supportedRange, type Dimensions, type Length } from "./measurements";
import { createMannequin, type Mannequin } from "./model";
import { createViewport, downloadMannequin, views, type View } from "./viewport";

type Props = {
  name: string;
  original: CharacterProfile;
  edits: ProfileEdits;
  onEdit: (edits: ProfileEdits) => void;
  saving: boolean;
  onSave: (patch: CharacterProfile) => Promise<boolean>;
  onPose: () => void;
};

function Preview({ model, active }: { model: Mannequin | null; active?: Length }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof createViewport> | null>(null);
  const [view, setView] = useState<View | null>("정면");
  const [guides, setGuides] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const lost = () => setFailed(true);
    try { scene.current = createViewport(host.current!, () => setView(null), lost); }
    catch { lost(); }
    return () => { scene.current?.dispose(); scene.current = null; };
  }, []);
  useEffect(() => model ? scene.current?.show(model) : undefined, [model]);
  useEffect(() => { scene.current?.highlight(guides, active); }, [model, guides, active]);
  function face(next: View) {
    scene.current?.face(next);
    setView(next);
  }

  return <section aria-label="마네킹 보기" className="mannequin-stage">
    <div ref={host} className="mannequin-canvas" hidden={!model || failed} />
    {!model ? <p className="mannequin-message">치수를 확인하면 마네킹이 표시됩니다.</p>
      : failed ? <p className="mannequin-message" role="alert">3D 보기를 열 수 없습니다. WebGL을 지원하는 브라우저에서 다시 열거나 GLB 파일을 내려받으세요.</p> : <>
      <div className="mannequin-presets" role="group" aria-label="시점">
        {(Object.keys(views) as View[]).map(key =>
          <Button key={key} variant="ghost" size="sm" aria-pressed={view === key} onClick={() => face(key)}>{key}</Button>)}
      </div>
      <Button className="mannequin-toggle" size="sm" variant="ghost" aria-pressed={guides} onClick={() => setGuides(!guides)}>
        <Ruler size={15} />치수선
      </Button>
      <div className="mannequin-navigation">
        <span>드래그로 회전 · 스크롤로 확대</span>
        <Button size="icon" variant="ghost" aria-label="축소" onClick={() => scene.current?.zoom(.8)}><Minus size={16} /></Button>
        <Button size="icon" variant="ghost" aria-label="확대" onClick={() => scene.current?.zoom(1.25)}><Plus size={16} /></Button>
        <Button size="icon" variant="ghost" aria-label="시점 초기화" onClick={() => face("정면")}><RotateCcw size={15} /></Button>
      </div>
    </>}
  </section>;
}

const display = (n: number) => Number(n.toFixed(2));

function prepareDraft(original: CharacterProfile, edits: ProfileEdits) {
  const initial = editableProfile(original);
  // A measurement save must leave any unrelated prompt draft in the editor.
  const otherEdits = { ...edits };
  const bodyEdits: ProfileEdits = {};
  for (const [key] of measurements) {
    if (edits[key] !== undefined) bodyEdits[key] = edits[key];
    delete otherEdits[key];
  }
  const dirty = Object.keys(bodyEdits).length > 0;
  const { profile, invalid } = profileChanges(bodyEdits, original);
  const input = { ...initial, ...profile };
  const fit = fitDimensions(input);
  const bad = measurements.filter(([key, label]) => invalid.includes(label) || fit.invalid.includes(key));
  const first = bad[0];
  const range = first && supportedRange(first[0], fit.dimensions.height_cm);
  const model = bad.length ? null : createMannequin(fit.dimensions);
  if (model) model.body.userData.automatic = measurements.flatMap(([key]) =>
    key !== "weight_kg" && input[key] == null ? [key] : []);
  return { initial, otherEdits, dirty, profile, invalid, input, bad, first, range, model };
}

export default function MannequinEditor({ name, original, edits, onEdit, saving, onSave, onPose }: Props) {
  const [active, setActive] = useState<Length>();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const [saved, setSaved] = useState(false);
  const { initial, otherEdits, dirty, profile, invalid, input, bad, first, range, model } =
    useMemo(() => prepareDraft(original, edits), [original, edits]);
  useEffect(() => () => model?.dispose(), [model]);
  function edit(key: keyof Dimensions, value: string) {
    const next = { ...edits, [key]: value };
    if (value === String(initial[key] ?? "")) delete next[key];
    onEdit(next);
    setSaved(false);
    setExportError(false);
  }
  async function download() {
    if (!model) return;
    setExporting(true);
    setExportError(false);
    try { await downloadMannequin(model, name); }
    catch { setExportError(true); }
    finally { setExporting(false); }
  }
  const derived = measurements.some(([key]) => key !== "weight_kg" && input[key] == null);
  return <div className="mannequin-layout">
    <Preview model={model} active={active} />
    <section className="mannequin-editor" aria-label="마네킹 치수">
      <div className="flex items-center justify-between gap-2">
        <h3>신체 치수</h3>
        <Button size="sm" variant="secondary" disabled={!model || exporting} onClick={download}>
          <Download size={15} />{exporting ? "내보내는 중…" : "GLB 다운로드"}
        </Button>
      </div>
      {exportError && <p className="mannequin-warning" role="alert">마네킹을 내보내지 못했습니다. 다시 시도하세요.</p>}
      <p>저장한 치수는 모든 룩과 특징 프롬프트에 반영됩니다.</p>
      <fieldset disabled={saving}>
        <legend className="sr-only">설정과 모델 측정값 비교</legend>
        <div className="mannequin-row mannequin-columns"><span>항목</span><span>설정값</span><span>모델 측정값</span></div>
        {measurements.map(([key, label, unit]) => {
          const actual = key === "weight_kg" ? undefined : model?.measured[key];
          const derived = input[key] == null;
          const matched = !derived && actual != null && Math.abs(actual - input[key]!) < .01;
          return <div key={key} className="mannequin-row" data-active={active === key}
            onFocus={() => setActive(key === "weight_kg" ? undefined : key)} onBlur={() => setActive(undefined)}>
            <label htmlFor={"body-" + key}>{label}</label>
            <div className="mannequin-input">
              <Input id={"body-" + key} inputMode="decimal" autoComplete="off" aria-invalid={bad.some(([k]) => k === key)}
                placeholder={actual == null ? "선택" : String(display(actual))}
                value={edits[key] ?? String(initial[key] ?? "")} onChange={e => edit(key, e.target.value)} />
              <span>{unit}</span>
            </div>
            <span className="mannequin-reading">
              {key === "weight_kg" ? "참고용" : actual == null ? "—" : <>
                {derived && <small>자동</small>}{display(actual)} cm
                {matched && <Check aria-label="일치" size={14} />}
              </>}
            </span>
          </div>;
        })}
      </fieldset>
      {first ? <p role="alert" className="mannequin-warning">
        {invalid.length ? invalid.join(", ") + "에 0보다 크고 9999 이하인 숫자를 입력하세요."
          : range && `현재 마네킹에서 지원하는 ${first[1]} 범위는 ${range[0]}~${range[1]} cm입니다.`}
      </p> : <div className="mannequin-notes">
        <p>어깨너비는 양쪽 어깨 기준점 사이 거리로, 둘레는 몸통 단면을 따라 측정합니다. 체중은 팔다리 굵기에만 참고합니다.</p>
        {derived && <p>빈 치수는 기본 비율로 표시하며 프로필에 저장하지 않습니다. 키의 기본값은 170 cm입니다.</p>}
        {initial !== original && <p>체형 설명에서 밑가슴둘레를 읽었습니다. 이 값을 수정해 저장하면 전용 치수로 옮겨집니다.</p>}
      </div>}
      <div className="profile-actions">
        <span role="status">{saving ? "저장 중…" : dirty ? "저장하지 않은 치수" : saved ? "치수를 저장했습니다" : ""}</span>
        {dirty && <Button size="sm" variant="ghost" disabled={saving} onClick={() => { onEdit(otherEdits); setSaved(false); }}>변경 취소</Button>}
        <Button disabled={saving || !dirty || !model} onClick={async () => {
          if (await onSave(profile)) { onEdit(otherEdits); setSaved(true); }
        }}>치수 저장</Button>
        <Button variant="lime" disabled={saving || !model} onClick={onPose}>포즈 만들기</Button>
      </div>
    </section>
  </div>;
}
