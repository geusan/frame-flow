import { useState } from "react";
import { ArrowUpRight, Check, Copy, X } from "lucide-react";
import Image from "next/image";
import dynamic from "next/dynamic";

import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CharacterLibrarySettings, CharacterRecord } from "@/lib/api";
import { characterGroups, coverView, identityName, lookName, viewLabel, type SaveSettings, type View } from "./library-model";
import { LibraryGallery } from "./library-gallery";
import { CharacterTraining } from "./character-training";
import { CanvasPicker, CharacterUsage } from "./character-canvas";
import { CharacterPrompts } from "./character-prompts";
import { characterPrompts, measurements, type ProfileEdits, type PromptKind } from "./profile-prompts";
import type { CharacterAction } from "./canvas-draft";

const MannequinEditor = dynamic(() => import("@/features/mannequin/mannequin-editor"), {
  ssr: false,
  loading: () => <p role="status" className="p-6">3D 마네킹을 준비하고 있습니다…</p>,
});
const PoseEditor = dynamic(() => import("@/features/mannequin/pose-editor"), {
  ssr: false,
  loading: () => <p role="status" className="p-6">포즈 편집기를 준비하고 있습니다…</p>,
});

type Props = {
  character: CharacterRecord;
  characters: CharacterRecord[];
  onOpen: (id: string) => void;
  onClose: () => void;
  onSave: (id: string, changes: Partial<CharacterLibrarySettings>) => Promise<void>;
  onTraining: (state: CharacterRecord["lora"]) => void;
};

export function CharacterDetail({ character, characters, onOpen, onClose, onSave, onTraining }: Props) {
  const [action, setAction] = useState<CharacterAction>();
  const [poseLink] = useState(() => {
    const id = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("pose");
    return id && (id === "selfie" || /^art_[a-zA-Z0-9_-]{1,64}$/.test(id)) ? id : undefined;
  });
  const [tab, setTab] = useState(poseLink ? "포즈 · 이미지" : "Gallery");
  const [promptKind, setPromptKind] = useState<PromptKind>("generation");
  const [reviewImage, setReviewImage] = useState<View>();
  const [edits, setEdits] = useState<ProfileEdits>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const groups = characterGroups(characters);
  const group = groups.find(items => items.includes(character))!;
  const name = identityName(group[0]);
  const dirty = Object.keys(edits).length > 0;
  const [pendingExit, setPendingExit] = useState<{ nextId?: string }>();
  function leave(nextId?: string) {
    if (saving || nextId === character.id) return;
    if (dirty) setPendingExit({ nextId });
    else if (nextId) onOpen(nextId);
    else onClose();
  }
  const openCharacterCanvas = (kind: "character" | "lora") => {
    if (dirty) {
      setTab("Prompts");
      setError("편집 중인 특징을 저장하거나 변경을 취소한 후 캔버스에서 사용하세요.");
      return;
    }
    const prompts = characterPrompts(group[0], character, group[0].library?.profile ?? {});
    setAction(kind === "character" ? { kind } : { kind, text: prompts.hasCriteria ? prompts.generation : "" });
  };
  const save: SaveSettings = async (id, changes) => {
    setError("");
    setSaving(true);
    try {
      await onSave(id, changes);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "변경 내용을 저장하지 못했습니다.");
      return false;
    } finally { setSaving(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open) leave(); }}>
    <DialogContent className="character-dialog">
      <header className="character-header">
        <div><DialogTitle>{name}</DialogTitle><DialogDescription>{lookName(character)} · 사진 {character.image_count}장</DialogDescription></div>
        <Button variant="lime" disabled={saving} onClick={() => openCharacterCanvas("character")}>캔버스에서 사용 <ArrowUpRight size={16} /></Button>
        <DialogClose asChild><Button variant="ghost" size="icon" aria-label="캐릭터 상세 닫기"><X size={18} /></Button></DialogClose>
      </header>
      {error && <div role="alert" className="character-error">{error}</div>}
      <Tabs value={tab} onValueChange={value => { if (!saving) setTab(value); }} className="character-tabs">
        <TabsList aria-label="캐릭터 상세">
          {["Gallery", "Prompts", "Mannequin", "포즈 · 이미지", "Looks", "Training", "Usage", "Details"].map(key => <TabsTrigger key={key} value={key}>
            {key === "Prompts" ? `특징 · 프롬프트${dirty ? " *" : ""}`
              : key === "Mannequin" ? `3D 마네킹${measurements.some(([k]) => k in edits) ? " *" : ""}` : key}
          </TabsTrigger>)}
        </TabsList>
        <TabsContent value="Gallery"><LibraryGallery character={character} group={group} save={save} saving={saving}
          onReview={image => { setReviewImage(image); setPromptKind("review"); setTab("Prompts"); }} /></TabsContent>
        <TabsContent value="Prompts" className="character-prompt-panel">
          <CharacterPrompts character={character} root={group[0]} shared={group.length > 1}
            kind={promptKind} onKind={setPromptKind} image={reviewImage} onImage={setReviewImage}
            edits={edits} onEdit={next => { setEdits(next); setError(""); }} save={save} saving={saving} onUse={setAction} />
        </TabsContent>
        <TabsContent value="Mannequin">
          <MannequinEditor name={name} original={group[0].library?.profile ?? {}} edits={edits} saving={saving}
            onEdit={next => { setEdits(next); setError(""); }}
            onSave={profile => save(character.id, { profile })} onPose={() => setTab("포즈 · 이미지")} />
        </TabsContent>
        <TabsContent value="포즈 · 이미지">
          <PoseEditor root={group[0]} character={character} edits={edits} onBusy={setSaving} poseLink={poseLink}
            onMeasurements={() => setTab("Mannequin")} />
        </TabsContent>
        <TabsContent value="Looks"><Looks character={character} group={group} candidates={groups.filter(items => items !== group && items.length === 1).map(items => items[0])}
          onOpen={leave} save={save} saving={saving || dirty} /></TabsContent>
        <TabsContent value="Training" forceMount className="data-[state=inactive]:hidden">
          <CharacterTraining character={character} onTraining={onTraining} onUse={() => openCharacterCanvas("lora")} />
        </TabsContent>
        <TabsContent value="Usage"><CharacterUsage character={character} /></TabsContent>
        <TabsContent value="Details"><div className="character-section">
          <h3>생성 정보</h3>
          <dl className="character-metadata">
            <dt>원본 이름</dt><dd>{character.name}</dd>
            <dt>생성일</dt><dd>{new Date(character.created_at).toLocaleString("ko-KR")}</dd>
            <dt>모델</dt><dd>{[character.model_alias, character.exact_model_id].filter(Boolean).join(" · ") || "기록 없음"}</dd>
            <dt>캐릭터 ID</dt><dd><CopyValue value={character.id} /></dd>
            <dt>프롬프트</dt><dd>{character.synopsis || "저장된 설명이 없습니다."}</dd>
          </dl>
          <h3>이미지 ID</h3>
          <dl className="character-metadata">{character.images.map(view => <div key={view.artifact_id}>
            <dt>{viewLabel(view)}</dt><dd><CopyValue value={view.artifact_id} /></dd>
          </div>)}</dl>
        </div></TabsContent>
      </Tabs>
      {action && <CanvasPicker character={character} name={name} action={action} onClose={() => setAction(undefined)} />}
      <AlertDialog open={!!pendingExit} onOpenChange={open => { if (!open) setPendingExit(undefined); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>저장하지 않은 특징이 있습니다</AlertDialogTitle>
            <AlertDialogDescription>이동하면 편집 중인 치수와 프롬프트 변경 사항이 사라집니다.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => { if (tab !== "Mannequin" && tab !== "포즈 · 이미지") setTab("Prompts"); }}>계속 편집</AlertDialogCancel>
            <AlertDialogAction onClick={() => pendingExit?.nextId ? onOpen(pendingExit.nextId) : onClose()}>변경 버리기</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DialogContent>
  </Dialog>;
}

function CopyValue({ value }: { value: string }) {
  const [status, setStatus] = useState("");
  return <Button variant="ghost" size="sm" onClick={async () => {
    try { await navigator.clipboard.writeText(value); setStatus("복사됨"); }
    catch { setStatus("복사 실패"); }
  }}>{value} {status ? <span aria-live="polite">{status}</span> : <Copy size={13} />}</Button>;
}

function Looks({ character, group, candidates, onOpen, save, saving }: {
  character: CharacterRecord; group: CharacterRecord[]; candidates: CharacterRecord[];
  onOpen: Props["onOpen"]; save: SaveSettings; saving: boolean;
}) {
  const [title, setTitle] = useState(lookName(character));
  const [candidateId, setCandidateId] = useState("");
  const candidate = candidates.find(item => item.id === candidateId);
  const [candidateName, setCandidateName] = useState("");
  const root = group[0];
  return <div className="character-section">
    <h3>{identityName(root)}의 룩 {group.length}개</h3>
    <div className="look-list">{group.map(item => {
      const url = coverView(item)?.url ?? item.cover_url;
      return <div key={item.id}>
        <button type="button" aria-current={item.id === character.id} onClick={() => onOpen(item.id)}>
          {url && <Image src={url} width={96} height={110} alt="" unoptimized />}
          <span>{lookName(item)}<small>{item.name} · {item.image_count}장</small></span>
          {item.id === character.id && <Check size={16} />}
        </button>
        {item !== root && <Button variant="secondary" size="sm" disabled={saving} onClick={() => save(item.id, { parent_id: null })}>분리</Button>}
      </div>;
    })}</div>
    <form className="character-row" onSubmit={event => { event.preventDefault(); void save(character.id, { look_name: title.trim() }); }}>
      <label>현재 룩 이름<Input maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <Button disabled={saving || !title.trim() || title.trim() === lookName(character)} variant="secondary">이름 저장</Button>
    </form>
    <h3>같은 인물의 룩 연결</h3>
    <p>같은 캐릭터인지 확인한 뒤 연결하세요. 사진과 학습 모델은 룩별로 유지됩니다.</p>
    {candidates.length ? <>
      <NativeSelect aria-label="연결할 캐릭터" value={candidateId} onChange={event => {
        const item = candidates.find(c => c.id === event.target.value);
        setCandidateId(event.target.value);
        setCandidateName(item ? item.library?.look_name || item.name.split(" · ").slice(1).join(" · ") || item.name : "");
      }}>
        <option value="">캐릭터 선택</option>
        {candidates.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </NativeSelect>
      {candidate && <div className="character-row">
        {coverView(candidate) && <Image src={coverView(candidate).url} width={68} height={84} alt={candidate.name} unoptimized />}
        <label>추가할 룩 이름<Input maxLength={120} value={candidateName} onChange={event => setCandidateName(event.target.value)} /></label>
        <Button disabled={saving || !candidateName.trim() || candidateName.trim().length > 120} onClick={async () => {
          if (await save(candidate.id, { parent_id: root.id, look_name: candidateName.trim() })) setCandidateId("");
        }}>룩 연결</Button>
      </div>}
    </> : <p>연결할 수 있는 개별 캐릭터가 없습니다.</p>}
  </div>;
}
