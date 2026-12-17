import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ImagePlus, Images, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { frameflowApi, type ArtifactListItem, type CharacterRecord } from "@/lib/api";
import { referenceImageLimit } from "@/features/nodes/contracts";
import { avatarAngles, creationDraft, creationOptions, type CreationMode } from "./canvas-draft";
import { coverView, lookName, type View } from "./library-model";
import { characterPrompts } from "./profile-prompts";

export type CreationSeed = { mode?: CreationMode; name?: string; photo?: View; criteria?: string };
export type CreationJob = { canvasId: string; targets: string[]; mode: CreationMode; runId: string };

const defaultPrompt = "기준 이미지의 얼굴과 체형, 머리 모양, 의상과 그림체를 유지해 주세요.";
const accepted = ["image/png", "image/jpeg", "image/webp"];
const loadCatalog = () => Promise.all([
  frameflowApi.listNodeDefinitions(), frameflowApi.listNodePortTypes(), frameflowApi.listModels(),
]);

type Props = {
  seed: CreationSeed;
  characters: CharacterRecord[];
  onStart: (job: CreationJob) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
};

export function CreationForm({ seed, characters, onStart, busy, setBusy }: Props) {
  const [sources, setSources] = useState<(View | File)[]>(seed.photo ? [seed.photo] : []);
  const [checkingImages, setCheckingImages] = useState(false);
  const [mode, setMode] = useState<CreationMode>(seed.mode ?? "avatar");
  const [name, setName] = useState(seed.name ?? "");
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [scenes, setScenes] = useState([""]);
  const [criteria, setCriteria] = useState(seed.criteria ?? "");
  const [modelId, setModelId] = useState("");
  const [aspect, setAspect] = useState("9:16");
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof loadCatalog>>>();
  const [catalogError, setCatalogError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [phase, setPhase] = useState("");
  const [uncertain, setUncertain] = useState("");
  const submitting = useRef(false);
  useEffect(() => {
    let active = true;
    loadCatalog().then(value => { if (active) { setCatalog(value); setCatalogError(false); } }).catch(() => { if (active) setCatalogError(true); });
    return () => { active = false; };
  }, [attempt]);
  const avatar = mode === "avatar";
  const { options, preferred, definition, providers } = creationOptions(mode, catalog?.[0] ?? [], catalog?.[2] ?? []);
  const model = modelId ? options.find(item => item.value === modelId) : preferred;
  const service = providers.find(item => item.provider === model?.provider);
  const configured = model?.configured;
  useEffect(() => {
    if (configured !== false) return;
    const refresh = () => setAttempt(n => n + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [configured]);
  const count = avatar ? avatarAngles.length : scenes.length;
  const texts = avatar ? [prompt] : scenes;
  const limit = definition ? referenceImageLimit(definition) ?? 1 : 1;
  const selected = avatar ? sources : sources.slice(0, 1);
  const valid = !checkingImages && selected.length > 0 && (name.trim() || !avatar) && texts.every(text => text.trim());
  function choose(photos: (View | File)[], character?: CharacterRecord) {
    setSources(photos);
    setError("");
    if (character) {
      const root = characters.find(item => item.id === character.library?.parent_id) ?? character;
      const saved = characterPrompts(root, character, root.library?.profile ?? {});
      setCriteria(saved.hasCriteria ? saved.criteria : "");
      setName(character.name);
    } else if (photos[0] !== sources[0]) setCriteria("");
  }
  async function start() {
    if (!valid || !catalog || !model?.configured || submitting.current || uncertain) return;
    submitting.current = true;
    setError("");
    setBusy(true);
    const displayName = name.trim() || "캐릭터 장면";
    let canvasId = "";
    try {
      const photos: View[] = [];
      for (const [index, source] of selected.entries()) {
        if (!(source instanceof File)) { photos.push(source); continue; }
        setPhase(`이미지 업로드 중… ${index + 1}/${selected.length}`);
        const asset = await frameflowApi.uploadArtifact(source);
        if (asset.type !== "Image") throw new Error("이미지 파일을 선택해 주세요.");
        const photo = { artifact_id: asset.artifact_id, url: asset.url, role: "reference" };
        photos.push(photo);
        setSources(current => current.map(item => item === source ? photo : item));
      }
      setPhase("캔버스 저장 중…");
      const prompts = texts.map(text => [criteria, text.trim()].filter(Boolean).join("\n\n"));
      const { document, targets } = creationDraft({
        mode, name: displayName, photo: photos[0], additionalPhotos: photos.slice(1), prompts, model, aspect,
      }, catalog[0], catalog[1]);
      const title = [avatar ? "아바타 8컷" : "자유 장면", displayName].join(" · ").slice(0, 120);
      const canvas = await frameflowApi.createCanvas(title, document);
      canvasId = canvas.id;
      setPhase("생성 요청 중…");
      const run = await frameflowApi.createCanvasRun({ canvas_id: canvasId, canvas_revision: canvas.revision, name: title });
      onStart({ mode, targets, canvasId, runId: run.id });
    } catch (err) {
      setError(err instanceof Error ? err.message : "생성을 시작하지 못했습니다.");
      if (canvasId) setUncertain(canvasId);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return <div className="creation-body">
    <div className="creation-scroll">
    <fieldset className="creation-fields" disabled={busy || !!uncertain}>
      <ReferenceImages sources={sources} limit={limit} characters={characters}
        onChoose={choose} checking={checkingImages} setChecking={setCheckingImages} />
      <section className="creation-options">
        <div role="group" className="profile-switch" aria-label="생성 방식">
          <Button variant="ghost" disabled={checkingImages} aria-pressed={avatar} onClick={() => setMode("avatar")}>기본 아바타 8장</Button>
          <Button variant="ghost" disabled={checkingImages} aria-pressed={!avatar} onClick={() => setMode("scenes")}>자유 장면</Button>
        </div>
        <label>캐릭터 이름{!avatar && " · 선택"}
          <Input maxLength={160} value={name} onChange={event => setName(event.target.value)} placeholder="예) 하린" />
        </label>
        {criteria && <details><summary>저장된 외형 기준 포함</summary><p>{criteria}</p></details>}
        {avatar ? <>
          <label>공통 프롬프트
            <Textarea value={prompt} maxLength={4000} rows={3} onChange={event => setPrompt(event.target.value)}
              placeholder="8장에 공통으로 적용할 의상, 헤어스타일, 외형을 적어 주세요." />
          </label>
          <div className="creation-angles">
            <strong>기본 8컷 구성</strong>
            <ol>{avatarAngles.map(angle => <li key={angle}>{angle}</li>)}</ol>
            <p>같은 배경에서 첫 전신 컷과 원본을 기준으로 나머지 7장을 만듭니다.</p>
          </div>
        </> : <div className="creation-scenes">
          {scenes.map((text, i) => <div key={i}>
            <label>장면 {i + 1}
              <Textarea maxLength={4000} rows={2} value={text} placeholder={["아침 햇살이 비치는 카페에서 책을 읽는 모습", "파란 재킷을 입고 비 오는 거리를 걷는 전신", "작업실에서 그림을 그리는 옆모습", "노을을 배경으로 웃는 상반신"][i]}
                onChange={event => setScenes(scenes.map((value, index) => index === i ? event.target.value : value))} />
            </label>
            {count > 1 && <Button variant="ghost" size="icon-sm" aria-label={`장면 ${i + 1} 삭제`} onClick={() => setScenes(scenes.filter((_, index) => index !== i))}><Trash2 size={15} /></Button>}
          </div>)}
          {count < 4 && <Button variant="secondary" size="sm" onClick={() => setScenes([...scenes, ""])}><Plus size={14} />장면 추가</Button>}
          <p>첫 번째 이미지를 기준으로 장면마다 한 장씩 만듭니다. 마음에 드는 결과를 골라 기본 아바타로 이어갈 수 있습니다.</p>
        </div>}
        <div className="creation-model">
          {!!providers.length && <div className="creation-services" role="group" aria-label="이미지 생성 서비스">
            {providers.map(item => <Button key={item.provider} size="sm" variant="ghost"
              aria-pressed={service === item} onClick={() => { if (service !== item) setModelId(item.first.value); }}>
              {item.label}{!item.first.configured && " · 설정 필요"}
            </Button>)}
          </div>}
          <label>이미지 모델
            <NativeSelect value={model?.value ?? ""} disabled={!service} onChange={event => setModelId(event.target.value)}>
              {!service && <option value="">{catalog ? "서비스를 선택해 주세요" : "모델 불러오는 중…"}</option>}
              {service?.models.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </NativeSelect>
          </label>
          <label>화면 비율<NativeSelect value={aspect} onChange={event => setAspect(event.target.value)}>
            {definition?.config_schema.properties.aspect_ratio?.enum?.map(value => <option key={value}>{value}</option>)}
          </NativeSelect></label>
        </div>
        {catalogError && <p role="alert">모델을 불러오지 못했습니다. <Button variant="secondary" size="sm" onClick={() => { setCatalogError(false); setAttempt(n => n + 1); }}>다시 시도</Button></p>}
        {service && !configured && <p role="status">
          <Link href="/settings" target="_blank" rel="noopener noreferrer">서비스 설정</Link>에서 {service.label}
          {service.provider === "openai" ? " 인증 방식을 API key로 설정하세요." : " 연결을 확인하세요."} 돌아오면 자동으로 새로고침합니다.
        </p>}
        {catalog && !options.length && <p role="alert">사용할 이미지 모델을 <Link href="/settings/models" target="_blank" rel="noopener noreferrer">모델 설정</Link>에서 확인하세요.</p>}
      </section>
    </fieldset>
    </div>
    {error && <p role="alert" className="creation-error">{error} {uncertain && <Link href={`/canvases/${encodeURIComponent(uncertain)}`}>중복 실행을 피하려면 저장된 캔버스에서 실행 상태를 확인하세요.</Link>}</p>}
    <footer>
      <p>새 캔버스에 저장하고 유료 생성을 실행합니다.<br />{avatar ? "완료되면 캐릭터 목록에 등록됩니다." : "결과는 이미지 보관함에 저장됩니다."}</p>
      <Button variant="lime" size="lg" disabled={!valid || !model?.configured || busy || !!uncertain} onClick={start}>
        {busy ? phase : avatar ? "아바타 8장 생성" : `장면 ${count}장 생성`}
      </Button>
    </footer>
  </div>;
}

function photoKey(photo: View | File) {
  return photo instanceof File ? `${photo.name}:${photo.size}:${photo.lastModified}` : photo.artifact_id;
}

function ReferencePreview({ photo, number }: { photo: View | File; number: number }) {
  const preview = useCallback((element: HTMLSpanElement | null) => {
    if (!element || !(photo instanceof File)) return;
    const local = URL.createObjectURL(photo);
    element.style.backgroundImage = `url(${local})`;
    return () => URL.revokeObjectURL(local);
  }, [photo]);
  const label = `참고 이미지 ${number}`;
  return photo instanceof File ? <span ref={preview} role="img" aria-label={label} />
    : <Image src={photo.url} alt={label} width={540} height={650} unoptimized />;
}

function ReferenceImages({ sources, limit, characters, onChoose, checking, setChecking }: {
  sources: (View | File)[];
  limit: number;
  characters: CharacterRecord[];
  onChoose: (photos: (View | File)[], character?: CharacterRecord) => void;
  checking: boolean;
  setChecking: (value: boolean) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [library, setLibrary] = useState<ArtifactListItem[]>();
  const [loading, setLoading] = useState(false);
  const [offset, setOffset] = useState(0);
  const multiple = limit > 1;
  const photos = sources.slice(0, limit);
  const full = multiple && photos.length >= limit;
  const busy = loading || checking;
  function add(items: (View | File)[], character?: CharacterRecord) {
    const next = character || !multiple ? [...items, ...sources.slice(1)] : [...sources, ...items];
    if (new Set(next.map(photoKey)).size !== next.length) {
      setError("이미 선택한 이미지입니다.");
      return;
    }
    setError("");
    onChoose(next, character);
    setLibrary(undefined);
  }
  async function selectFiles(files: File[]) {
    if (!files.length || busy) return;
    if (files.length > limit - (multiple ? photos.length : 0)) {
      setError(`이미지는 최대 ${limit}장까지 선택할 수 있습니다.`);
      return;
    }
    if (files.some(image => !accepted.includes(image.type))) { setError("PNG, JPEG, WebP 파일을 선택해 주세요."); return; }
    setChecking(true);
    try {
      for (const image of files) {
        const local = URL.createObjectURL(image);
        try {
          const img = new window.Image();
          img.src = local;
          await img.decode();
        } finally { URL.revokeObjectURL(local); }
      }
      add(files);
    } catch {
      setError("이미지를 읽을 수 없습니다. 다른 파일을 선택해 주세요.");
    } finally { setChecking(false); }
  }
  async function browse(at: number) {
    setLoading(true);
    setError("");
    try {
      const items = await frameflowApi.listArtifacts(["Image"], 25, at);
      setLibrary(items);
      setOffset(at);
    } catch { setError("이미지 보관함을 불러오지 못했습니다."); }
    finally { setLoading(false); }
  }
  return <section className="creation-reference">
    <strong>{multiple ? `참고 이미지 · ${photos.length} / ${limit}` : "기준 이미지"}</strong>
    <input hidden type="file" ref={file} multiple={multiple} accept={accepted.join(",")} onChange={event => {
      void selectFiles(Array.from(event.target.files ?? []));
      event.target.value = "";
    }} />
    {library ? <div className="creation-browser">
      <div>{library.slice(0, 24).map(item => <button type="button" key={item.id} title={item.filename}
        disabled={busy || full || !accepted.includes(item.content_type) || sources.some(photo => photoKey(photo) === item.id)}
        onClick={() => add([{ artifact_id: item.id, url: item.url, role: "reference" }])}>
        <Image alt={item.filename} src={item.url} width={90} height={110} unoptimized />
      </button>)}
      {!library.length && <p>저장된 이미지가 없습니다.</p>}</div>
      <div>
        <Button size="sm" variant="ghost" disabled={busy || !offset} onClick={() => browse(offset - 24)}>이전</Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => setLibrary(undefined)}>돌아가기</Button>
        <Button size="sm" variant="ghost" disabled={busy || library.length <= 24} onClick={() => browse(offset + 24)}>다음</Button>
      </div>
    </div> : <div className="creation-drop"
      onDragOver={e => e.preventDefault()} onDrop={e => {
        e.preventDefault();
        if (!e.currentTarget.closest("fieldset:disabled")) void selectFiles(Array.from(e.dataTransfer.files));
      }}>
      {photos.map((photo, index) => <figure key={photoKey(photo)}>
        <ReferencePreview photo={photo} number={index + 1} />
        {multiple && <figcaption>{index + 1}</figcaption>}
        <button type="button" disabled={busy} aria-label={`참고 이미지 ${index + 1} 삭제`} onClick={() => {
          setError("");
          onChoose(sources.filter((_, i) => i !== index));
        }}><Trash2 size={15} /></button>
      </figure>)}
      {(!photos.length || (photos.length > 1 && photos.length % 2 === 1 && !full)) &&
        <button type="button" disabled={busy} aria-label="기준 이미지 파일 선택" onClick={() => file.current?.click()}>
          <ImagePlus size={28} strokeWidth={1.5} />
          <strong>{photos.length ? "이미지 추가" : "이미지를 끌어오거나 클릭하세요"}</strong>
          <span>PNG · JPEG · WebP</span>
        </button>}
    </div>}
    {!multiple && sources.length > 1 && <p>자유 장면에는 첫 번째 이미지만 사용합니다. 나머지는 아바타 설정에 유지됩니다.</p>}
    <div className="creation-image-actions">
      <Button variant="secondary" disabled={busy || full} onClick={() => file.current?.click()}><ImagePlus size={16} />
        {photos.length ? multiple ? "파일 추가" : "파일 교체" : "파일 선택"}
      </Button>
      <Button variant="secondary" disabled={busy || full || !!library} onClick={() => browse(0)}><Images size={16} />{loading ? "불러오는 중…" : "이미지 보관함"}</Button>
    </div>
    {!!characters.length && <NativeSelect disabled={busy} aria-label="저장한 캐릭터 사용" value="" onChange={event => {
      const character = characters.find(c => c.id === event.target.value);
      if (character) add([coverView(character)], character);
    }}><option value="">{multiple && photos.length ? "첫 이미지를 캐릭터 대표 사진으로 교체" : "저장한 캐릭터의 대표 사진과 특징 사용"}</option>
      {characters.map(c => <option key={c.id} value={c.id} disabled={!coverView(c)}>{c.name} · {lookName(c)}</option>)}
    </NativeSelect>}
    {error && <p role="alert" className="creation-error">{error}</p>}
  </section>;
}
