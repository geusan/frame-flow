"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Download, Hand, Maximize, Minus, Plus, Redo2, RotateCcw, Undo2 } from "lucide-react";
import { characterPrompts, editableProfile, profileChanges, type ProfileEdits } from "@/components/characters/profile-prompts";
import { coverView, identityName } from "@/components/characters/library-model";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { frameflowApi, type CharacterRecord } from "@/lib/api";
import { fitDimensions } from "./measurements";
import { createMannequin } from "./model";
import { groups, handles, normalizePose, partTitles, presets, type Part, type Pose } from "./pose";
import { poseCatalog, type PoseCatalog } from "./pose-scene";
import { ExistingPoseReview } from "./pose-review";
import { PoseGeneration } from "./pose-generation";
import { usePoseLibrary } from "./pose-library";
import { savedFrame } from "./pose-storage";
import { createViewport, downloadPoseFile, selfieFrame, views, type Framing, type View } from "./viewport";

type Props = {
  root: CharacterRecord;
  character: CharacterRecord;
  edits: ProfileEdits;
  poseLink?: string;
  onBusy: (busy: boolean) => void;
  onMeasurements: () => void;
};

type Draft = { pose: Pose; preset: string; scene: string; aspect: string; framing?: Framing };
type Snapshot = Omit<Draft, "scene"> & { scene?: string };
const selfieScene = "오른팔을 화면 왼쪽 아래로 뻗어 눈높이보다 높은 곳에서 찍은 셀카. 고개를 살짝 돌려 렌즈를 바라본다. 휴대폰과 쥔 손은 화면 밖에 있다.";

function loadDraft(key: string, notes: string, initialScale?: number): Draft & { savedId?: string } {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
    const [w, h] = typeof saved?.aspect === "string" ? saved.aspect.split(":").map(Number) : [];
    if (saved && typeof saved.scene === "string" && /^\d{1,2}:\d{1,2}$/.test(saved.aspect)
      && w / h >= .25 && w / h <= 4) {
      return { pose: normalizePose(saved.pose), preset: Object.hasOwn(presets, saved.preset) ? saved.preset : "",
        scene: saved.followNotes ? notes : saved.scene.slice(0, 1500), aspect: saved.aspect, framing: saved.framing,
        savedId: typeof saved.savedId === "string" ? saved.savedId : undefined };
    }
  } catch { /* Storage is optional. */ }
  if (initialScale) return { pose: presets.셀카, preset: "셀카", scene: selfieScene, aspect: "4:5", framing: selfieFrame(initialScale) };
  return { pose: {}, preset: "기본", scene: notes, aspect: "9:16" };
}

function poseSource(root: CharacterRecord, character: CharacterRecord, edits: ProfileEdits) {
  const original = root.library?.profile ?? {};
  const { profile, invalid, look_description } = profileChanges(edits, original);
  const input = { ...editableProfile(original), ...profile };
  const { dimensions, invalid: outside } = fitDimensions(input);
  const look = look_description === undefined ? character : {
    ...character, library: { parent_id: null, cover_id: null, pinned_ids: [], look_name: "", ...character.library, look_description },
  };
  const criteria = characterPrompts(root, look, input).criteria;
  const model = invalid.length || outside.length ? undefined : createMannequin(dimensions);
  return { model, dimensions, criteria, notes: input.generation_notes ?? "", focus: input.review_notes ?? "" };
}

export default function PoseEditor({ root, character, edits, poseLink, onBusy, onMeasurements }: Props) {
  // Linked poses and the user's current scene get independent working copies.
  const key = "frameflow:pose:v1:" + character.id + (poseLink ? ":" + poseLink : "");
  const [reviewing, setReviewing] = useState(false);
  const { model, dimensions, criteria, notes, focus } = useMemo(() => poseSource(root, character, edits), [root, character, edits]);
  const [initial] = useState(() => loadDraft(key, notes, poseLink === "selfie" ? model?.joints.scale : undefined));
  const [pose, setPose] = useState(initial.pose);
  const [preset, setPreset] = useState(initial.preset);
  const [scene, setScene] = useState(initial.scene);
  const [part, setPart] = useState<Part>("torso");
  const [ratio, setRatio] = useState(initial.aspect);
  const [view, setView] = useState<View | "셀카" | null>(initial.framing ? null : "사선");
  const [pan, setPan] = useState(false);
  const [markers, setMarkers] = useState(true);
  const grab = useRef<{ pointer: number; dx: number; dy: number; moved?: boolean } | null>(null);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [failed, setFailed] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const [catalog, setCatalog] = useState<PoseCatalog>();
  const [connectionError, setConnectionError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const viewport = useRef<ReturnType<typeof createViewport> | null>(null);
  const aspect = catalog?.aspects.length && !catalog.aspects.includes(ratio) ? catalog.aspects[0] : ratio;
  const frame = useRef(initial.framing);
  const savedId = useRef(initial.savedId);
  useEffect(() => {
    let active = true;
    poseCatalog(frameflowApi).then(c => { if (active) setCatalog(c); })
      .catch(() => { if (active) setConnectionError(true); });
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => {
    if (!host.current || !model) return;
    const lost = () => setFailed(true);
    try {
      const stage = createViewport(host.current, () => setView(null), lost, true);
      viewport.current = stage;
      const hide = stage.show(model);
      stage.face("사선");
      return () => {
        frame.current = stage.framing();
        hide();
        stage.dispose();
        model.dispose();
        viewport.current = null;
      };
    } catch { lost(); }
  }, [model]);
  useEffect(() => { viewport.current?.pose(pose); }, [pose, model]);
  useEffect(() => {
    viewport.current?.aspect(aspect);
    if (frame.current) viewport.current?.restoreFrame(frame.current);
    frame.current = undefined;
  }, [aspect, model]);
  useEffect(() => {
    const save = () => {
      try {
        const framing = viewport.current?.framing() ?? frame.current;
        sessionStorage.setItem(key, JSON.stringify({ pose, preset, scene, aspect, framing, savedId: savedId.current, followNotes: scene === notes }));
      } catch { /* The editor also works without session storage. */ }
    };
    window.addEventListener("pagehide", save);
    return () => { window.removeEventListener("pagehide", save); save(); };
  }, [key, pose, preset, scene, aspect, notes]);

  function snapshot(includeScene = false) {
    return { pose, preset, aspect, scene: includeScene ? scene : undefined, framing: viewport.current?.framing() };
  }
  function checkpoint(includeScene = false) {
    setPast([...past.slice(-29), snapshot(includeScene)]);
    setFuture([]);
  }
  function step(undo: boolean) {
    const from = undo ? past : future;
    const next = from.at(-1);
    if (!next) return;
    setPast(undo ? past.slice(0, -1) : [...past, snapshot(next.scene !== undefined)]);
    setFuture(undo ? [...future, snapshot(next.scene !== undefined)] : future.slice(0, -1));
    applySnapshot(next);
  }
  function applySnapshot(next: Snapshot) {
    if (next.scene !== undefined) setScene(next.scene);
    setPose(next.pose);
    setPreset(next.preset);
    if (next.aspect !== aspect) {
      frame.current = next.framing;
      setRatio(next.aspect);
    } else if (next.framing) viewport.current?.restoreFrame(next.framing);
    setView(null);
  }
  const library = usePoseLibrary({
    characterId: character.id, link: poseLink?.startsWith("art_") ? poseLink : undefined,
    workingCopy: initial.savedId, onSelect: id => { savedId.current = id; },
    disabled: failed || !model, onBusy,
    snapshot() {
      const stage = viewport.current;
      if (!stage) return;
      return { stage, current: { pose, preset, scene, aspect, dimensions, framing: stage.framing() } };
    },
    restore({ document }) {
      checkpoint(true);
      applySnapshot({
        pose: normalizePose(document.pose), aspect: document.aspect, scene: document.scene,
        preset: Object.hasOwn(presets, document.preset) ? document.preset : "", framing: savedFrame(document),
      });
    },
  });
  function frameSelfie() {
    if (!model) return;
    setView("셀카");
    if (!catalog || catalog.aspects.includes("4:5")) setRatio("4:5");
    viewport.current?.restoreFrame(selfieFrame(model.joints.scale));
  }
  function choose(name: string) {
    checkpoint();
    const next = presets[name];
    setPose(next);
    setPreset(name);
    viewport.current?.pose(next);
    if (name === "셀카") frameSelfie();
    else if (viewport.current?.isPerspective()) {
      setView("사선");
      viewport.current.face("사선");
    } else viewport.current?.fitFrame();
  }
  function change(joint: string, value: number) {
    setPreset("");
    setPose(current => ({ ...current, [part]: { ...current[part], [joint]: value } }));
  }
  async function download(format: "png" | "glb") {
    const stage = viewport.current;
    if (!stage) return;
    setError("");
    setExporting(true);
    try {
      if (format === "png") downloadPoseFile(await stage.capture());
      else downloadPoseFile(await stage.poseFile(), identityName(root) + "-pose.glb");
    } catch { setError(`포즈 ${format.toUpperCase()}를 저장하지 못했습니다. 3D 화면을 다시 열어 주세요.`); }
    finally { setExporting(false); }
  }
  const reviewPanel = reviewing && <ExistingPoseReview name={identityName(root)} photos={character.images} catalog={catalog}
    focus={focus} onBusy={onBusy} onBack={() => setReviewing(false)} />;
  const openReview = <Button variant="secondary" size="sm" onClick={() => setReviewing(true)}>기존 결과 검수</Button>;
  if (!model) return reviewPanel || <div className="character-section">
    <p>포즈를 만들기 전에 3D 마네킹의 치수를 확인하세요.</p>
    <Button variant="secondary" onClick={onMeasurements}>신체 치수 확인</Button>{openReview}
  </div>;
  const angles: Record<string, number | undefined> = pose[part] ?? {};
  return <>{reviewPanel}<div className="mannequin-layout pose-layout" hidden={reviewing}>
    <section className="mannequin-stage pose-stage" aria-label="이미지 구도">
      <div ref={host} className="mannequin-canvas" data-markers={markers && !failed}>
        {handles.map(handle => {
          const [name, group, title] = handle;
          return <Button key={name} size="icon-sm" variant="ghost" data-joint={name} className="pose-handle"
            title={title + " 드래그"} aria-label={title + " 조정"} data-selected={part === group}
            onClick={() => setPart(group)}
            onPointerDown={e => {
              if (e.button !== 0 || grab.current) return;
              const box = e.currentTarget.getBoundingClientRect();
              e.currentTarget.setPointerCapture(e.pointerId);
              grab.current = { pointer: e.pointerId, dx: box.left + box.width / 2 - e.clientX, dy: box.top + box.height / 2 - e.clientY };
              setPart(group);
            }}
            onLostPointerCapture={() => { grab.current = null; }}
            onPointerMove={e => {
              const start = grab.current;
              if (start?.pointer !== e.pointerId) return;
              const next = viewport.current?.move(handle, e.clientX + start.dx, e.clientY + start.dy);
              if (!next) return;
              if (!start.moved) { checkpoint(); start.moved = true; }
              setPose(next);
              setPreset("");
            }} />;
        })}
      </div>
      {failed && <p className="mannequin-message" role="alert">WebGL을 사용할 수 없습니다. 3D 화면을 다시 열어 주세요.</p>}
      <div className="mannequin-presets" role="group" aria-label="포즈 시점">
        {(Object.keys(views) as View[]).map(v => <Button size="sm" variant="ghost" aria-pressed={view === v}
          key={v} onClick={() => { setView(v); viewport.current?.face(v); }}>{v}</Button>)}
        <Button size="icon-sm" variant="ghost" aria-label="셀카 구도" title="현재 자세로 셀카 구도 복원"
          aria-pressed={view === "셀카"} onClick={() => { checkpoint(); frameSelfie(); }}><Camera size={15} /></Button>
      </div>
      <NativeSelect aria-label="화면 비율" value={aspect} onChange={e => setRatio(e.target.value)}>
        {(catalog?.aspects.length ? catalog.aspects : [aspect]).map(option => <option key={option}>{option}</option>)}
      </NativeSelect>
      <div className="mannequin-navigation">
        <span>{markers && "관절을 끌어 조정 · "}{pan ? "배경 이동" : "배경 회전"}</span>
        <Button size="sm" variant="ghost" aria-pressed={markers} onClick={() => setMarkers(!markers)}>관절</Button>
        <Button size="icon" variant="ghost" aria-label="이동 모드" title="이동 모드" aria-pressed={pan}
          onClick={() => { viewport.current?.pan(!pan); setPan(!pan); }}><Hand size={16} /></Button>
        <Button size="icon" variant="ghost" aria-label="축소" onClick={() => viewport.current?.zoom(.8)}><Minus size={16} /></Button>
        <Button size="icon" variant="ghost" aria-label="확대" onClick={() => viewport.current?.zoom(1.25)}><Plus size={16} /></Button>
        <Button size="icon" variant="ghost" title="전신 맞춤" aria-label="전신 맞춤"
          onClick={() => { setView(null); viewport.current?.fitFrame(); }}><Maximize size={15} /></Button>
      </div>
    </section>
    <section className="mannequin-editor pose-editor" aria-label="포즈 편집">
      <div className="flex flex-wrap items-center gap-1">
        <h3 className="mr-auto">포즈 편집</h3>
        {openReview}
        <Button size="icon-sm" variant="ghost" disabled={!past.length} title="포즈 실행 취소" aria-label="포즈 실행 취소"
          onClick={() => step(true)}><Undo2 size={15} /></Button>
        <Button size="icon-sm" variant="ghost" disabled={!future.length} title="포즈 다시 실행" aria-label="포즈 다시 실행"
          onClick={() => step(false)}><Redo2 size={15} /></Button>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="secondary" disabled={failed || exporting} onClick={() => download("png")}
            aria-label="포즈 PNG" title="현재 구도를 PNG로 저장"><Download size={14} />PNG</Button>
          <Button size="sm" variant="secondary" disabled={failed || exporting} onClick={() => download("glb")}
            aria-label="포즈 GLB" title="현재 포즈와 카메라를 GLB로 저장"><Download size={14} />GLB</Button>
        </div>
      </div>
      {error && <p role="alert" className="mannequin-warning">{error}</p>}
      <div role="group" className="pose-presets" aria-label="기본 동작">
        {Object.keys(presets).map(name => <Button size="sm" variant="secondary" key={name} aria-pressed={preset === name}
          onClick={() => choose(name)}>{name}</Button>)}
      </div>
      {library.panel}
      <div className="pose-joints">
        <div className="flex justify-between items-center gap-2">
          <NativeSelect value={part} aria-label="조정할 부위" onChange={e => setPart(e.target.value as Part)}>
            {(Object.keys(groups) as Part[]).map(p => <option key={p} value={p}>{partTitles[p]}</option>)}
          </NativeSelect>
          <Button size="sm" variant="ghost" onClick={() => { checkpoint(); setPose({ ...pose, [part]: {} }); setPreset(""); }}>
            <RotateCcw size={13} />이 부위 초기화
          </Button>
        </div>
        {Object.entries(groups[part]).map(([key, [title, min, max]]) =>
          <label key={key}>{title}
            <input aria-label={title} type="range" min={min} max={max} value={Math.round(angles[key] ?? 0)}
              onPointerDown={() => checkpoint()}
              onKeyDown={e => { if (!e.repeat && /^(Arrow|Page|Home|End)/.test(e.key)) checkpoint(); }}
              onChange={e => change(key, e.target.valueAsNumber)} />
            <output>{Math.round(angles[key] ?? 0)}°</output>
          </label>)}
      </div>
      {connectionError && <p role="alert">모델 목록을 불러오지 못했습니다. <Button variant="secondary" size="sm" onClick={() => {
        setConnectionError(false); setAttempt(n => n + 1);
      }}>다시 시도</Button></p>}
      {Object.keys(edits).length > 0 && <p>저장하지 않은 특징과 치수가 이번 장면에 포함됩니다.</p>}
      <PoseGeneration name={identityName(root)} photo={coverView(character)} criteria={criteria} aspect={aspect}
        catalog={catalog} focus={focus} scene={scene} onScene={setScene} savePreview={library.savePreview} storageKey={key + ":job"} disabled={failed || library.busy} onBusy={onBusy} />
    </section>
  </div></>;
}
