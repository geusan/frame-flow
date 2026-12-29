import { useState } from "react";
import Image from "next/image";
import { ArrowUpRight, Check, Copy, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { frameflowApi, type CharacterRecord } from "@/lib/api";
import { coverView, lookName, viewLabel, type SaveSettings, type View } from "./library-model";
import { characterPrompts, editableProfile, measurements, profileChanges, traits, type ProfileEdits, type PromptAction, type PromptKind } from "./profile-prompts";

type Props = {
  root: CharacterRecord;
  character: CharacterRecord;
  shared: boolean;
  edits: ProfileEdits;
  onEdit: (next: ProfileEdits) => void;
  kind: PromptKind;
  onKind: (kind: PromptKind) => void;
  image?: View;
  onImage: (image: View) => void;
  saving: boolean;
  save: SaveSettings;
  onUse: (action: PromptAction) => void;
};

export function CharacterPrompts({ root, character, shared, edits, onEdit, kind, onKind, image, onImage, save, saving, onUse }: Props) {
  const [saved, setSaved] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const [includeReview, setIncludeReview] = useState(false);
  const original = editableProfile(root.library?.profile ?? {});
  const { profile, look_description, invalid } = profileChanges(edits, root.library?.profile);
  const previewLook = look_description === undefined ? character : {
    ...character, library: { parent_id: null, cover_id: null, pinned_ids: [], look_name: "", ...character.library, look_description },
  };
  const prompts = characterPrompts(root, previewLook, { ...original, ...profile });
  const ready = prompts.hasCriteria && !invalid.length;
  const dirty = Object.keys(edits).length > 0;
  const portrait = coverView(character);
  const notes = kind === "generation" ? "generation_notes" : "review_notes";
  const value = (key: keyof ProfileEdits) =>
    edits[key] ?? (key === "look_description" ? character.library?.look_description ?? "" : String(original[key] ?? ""));
  function edit(key: keyof ProfileEdits, input: string) {
    const next = { ...edits, [key]: input };
    const previous = key === "look_description" ? character.library?.look_description : original[key];
    if (input === String(previous ?? "")) delete next[key];
    onEdit(next);
    setSaved(false);
    setCopyStatus("");
  }
  async function persist() {
    if (saving || invalid.length) return false;
    const hasProfile = Object.keys(profile).length > 0;
    const appearance = look_description === undefined ? {} : { look_description };
    if (!await save(character.id, { ...(hasProfile ? { profile } : {}), ...appearance })) return false;
    onEdit({});
    setSaved(true);
    return true;
  }
  async function addToCanvas() {
    if (!ready || (dirty && !await persist())) return;
    if (kind === "generation") onUse({ kind, text: prompts.generation, review: includeReview ? prompts.review : undefined });
    else if (image) onUse({ kind, text: prompts.review, image });
  }
  return <div className="character-prompts">
    <section aria-label="캐릭터 기준" className="profile-editor">
      <div className="profile-heading">
        {portrait && <Image src={portrait.url} alt="" width={48} height={60} unoptimized />}
        <div><h3>신체 치수와 외형</h3>
          <p>{shared ? "연결된 모든 룩이 이 기준을 공유합니다." : "두 프롬프트에 공통으로 쓸 특징을 입력하세요."} 빈칸은 제외됩니다.</p>
        </div>
      </div>
      <fieldset disabled={saving}>
        <legend className="sr-only">신체 치수</legend>
        <div className="profile-measurements">
          {measurements.map(([key, label, unit]) => <label key={key}>{label}
            <span><Input value={value(key)} inputMode="decimal" aria-invalid={invalid.includes(label)}
              onChange={e => edit(key, e.target.value)} autoComplete="off" /><span>{unit}</span></span>
          </label>)}
        </div>
        {invalid.length > 0 && <p className="profile-warning" role="alert">{invalid.join(", ")}에 0보다 크고 9999 이하인 숫자를 입력하세요.</p>}
        <div className="profile-traits">
          {traits.map(([key, label, example]) => <label key={key}>{label}
            <Textarea rows={2} placeholder={example} value={value(key)} maxLength={500} onChange={e => edit(key, e.target.value)} />
          </label>)}
        </div>
        <label>이 룩의 특징 · {lookName(character)}
          <Textarea rows={2} maxLength={800} value={value("look_description")} placeholder="이 룩에만 적용할 머리 모양, 의상, 액세서리"
            onChange={e => edit("look_description", e.target.value)} />
        </label>
      </fieldset>
      <div className="profile-actions">
        <span role="status">{saving ? "저장 중…" : dirty ? "저장하지 않은 변경 사항" : saved ? "저장했습니다" : ""}</span>
        {dirty && <Button size="sm" variant="ghost" disabled={saving} onClick={() => { onEdit({}); setCopyStatus(""); }}>변경 취소</Button>}
        <Button variant="secondary" onClick={persist} disabled={saving || !dirty || !!invalid.length}>기준 저장</Button>
      </div>
    </section>
    <section aria-label="프롬프트 미리보기" className="profile-output">
      <div className="profile-switch" role="group" aria-label="프롬프트 용도">
        <Button variant="ghost" aria-pressed={kind === "generation"} onClick={() => { onKind("generation"); setCopyStatus(""); }}>생성용 프롬프트</Button>
        <Button variant="ghost" aria-pressed={kind === "review"} onClick={() => { onKind("review"); setCopyStatus(""); }}>검수용 프롬프트</Button>
      </div>
      <label>{kind === "generation" ? "장면과 연출" : "중점 검수 사항"}{shared ? " · 모든 룩 공통" : " · 선택"}
        <Textarea rows={2} maxLength={1000} disabled={saving} value={value(notes)} onChange={e => edit(notes, e.target.value)}
          placeholder={kind === "generation" ? "예) 카페에서 책을 읽는 모습, 측면 자연광" : "예) 눈 아래 점의 위치와 어깨 비율을 특히 확인"} />
      </label>
      {kind === "review" && <ReviewPhotos character={character} selected={image} onSelect={onImage} />}
      <div className="profile-preview" tabIndex={0} role="region" aria-label={kind === "generation" ? "생성 프롬프트 원문" : "검수 프롬프트 원문"}>
        {ready ? prompts[kind] : <p>{invalid.length ? "치수를 확인하면 프롬프트가 표시됩니다." :
          "치수나 외형 특징을 한 가지 이상 입력하면 같은 기준으로 생성용과 검수용 프롬프트가 만들어집니다."}</p>}
      </div>
      {kind === "generation" ?
        <label className="profile-check"><input type="checkbox" checked={includeReview} onChange={e => setIncludeReview(e.target.checked)} />
          캔버스에서 생성 결과를 바로 검수하도록 연결</label>
        : <p>사진으로 실측할 수 없는 치수는 판단 불가로 표시합니다. 프롬프트를 복사할 때는 검수할 사진을 따로 첨부하세요.</p>}
      <div className="profile-actions">
        <span role="status">{copyStatus}</span>
        <Button variant="secondary" disabled={!ready} onClick={async () => {
          try { await navigator.clipboard.writeText(prompts[kind]); setCopyStatus("복사했습니다"); }
          catch { setCopyStatus("원문을 선택해 복사하세요."); }
        }}>{copyStatus === "복사했습니다" ? <Check /> : <Copy />}복사</Button>
        <Button variant="lime" disabled={!ready || saving || (kind === "review" && !image)} onClick={addToCanvas}>
          {dirty ? "저장 후 캔버스에 추가" : "캔버스에 추가"}<ArrowUpRight />
        </Button>
      </div>
    </section>
  </div>;
}

function ReviewPhotos({ character, selected, onSelect }: { character: CharacterRecord; selected?: View; onSelect: (item: View) => void }) {
  const [page, setPage] = useState<View[]>();
  const [offset, setOffset] = useState(0);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load(at: number) {
    setBusy(true);
    setError("");
    try {
      const photos = await frameflowApi.listArtifacts(["Image"], 13, at);
      setPage(photos.slice(0, 12).map(item => ({ artifact_id: item.id, url: item.url, role: item.filename })));
      setOffset(at);
      setMore(photos.length > 12);
    } catch { setError("이미지를 불러오지 못했습니다. 다시 시도하세요."); }
    finally { setBusy(false); }
  }
  const photos = page ?? character.images;
  return <div className="profile-photos">
    <div>
      <strong>{selected ? "검수할 사진" : "캔버스에서 검수할 사진 선택"}</strong>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setError(""); if (page) setPage(undefined); else void load(0); }}>
        <Images />{page ? "캐릭터 사진" : "이미지 보관함"}
      </Button>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="profile-thumbs" aria-busy={busy}>
      {selected && !photos.some(item => item.artifact_id === selected.artifact_id) &&
        <Image src={selected.url} alt="선택한 검수 사진" width={48} height={60} unoptimized />}
      {page && <Button variant="secondary" size="sm" disabled={busy || offset === 0} onClick={() => load(offset - 12)}>이전</Button>}
      {photos.map((photo, index) => <button key={photo.artifact_id} type="button" title={viewLabel(photo)}
        aria-pressed={selected?.artifact_id === photo.artifact_id} onClick={() => onSelect(photo)}>
        <Image width={48} height={60} alt={`${index + 1} · ${viewLabel(photo)}`} src={photo.url} unoptimized />
      </button>)}
      {!photos.length && <p>사진이 없습니다.</p>}
      {page && <Button variant="secondary" size="sm" disabled={busy || !more} onClick={() => load(offset + 12)}>다음</Button>}
    </div>
  </div>;
}
