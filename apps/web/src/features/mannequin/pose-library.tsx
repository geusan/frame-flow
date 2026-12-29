import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CloudUpload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { frameflowApi, type CharacterPoseRecord } from "@/lib/api";
import type { createViewport } from "./viewport";
import { matchingPose, poseSettings, sameDimensions, storePose, type CurrentPose } from "./pose-storage";

type Options = {
  characterId: string;
  link?: string;
  workingCopy?: string;
  onSelect: (id: string) => void;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  restore: (record: CharacterPoseRecord) => void;
  snapshot: () => { current: CurrentPose; stage: ReturnType<typeof createViewport> } | undefined;
};

export function usePoseLibrary({ characterId, link, workingCopy, onSelect, disabled, onBusy, restore, snapshot }: Options) {
  const [items, setItems] = useState<CharacterPoseRecord[]>();
  const [selectedId, setSelectedId] = useState("");
  const [name, setName] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const selected = items?.find(item => item.id === selectedId);

  function select(record: CharacterPoseRecord) {
    setSelectedId(record.id);
    onSelect(record.id);
    setName(record.document.name);
  }

  function open(record: CharacterPoseRecord) {
    const active = snapshot();
    select(record);
    setError("");
    setStatus(active && !sameDimensions(active.current.dimensions, record.document.dimensions)
      ? "현재 신체 치수에 맞춰 불러왔습니다. 원본 파일은 그대로 유지됩니다." : "");
    restore(record);
  }

  const openLinked = useEffectEvent((records: CharacterPoseRecord[]) => {
    // A tab switch restores the local working copy, including unsaved edits.
    const previous = records.find(item => item.id === workingCopy);
    if (previous) return select(previous);
    if (!link) return;
    const record = records.find(item => item.id === link);
    if (record) open(record);
    else setError("이 캐릭터에서 링크한 포즈를 찾을 수 없습니다.");
  });

  useEffect(() => {
    let active = true;
    frameflowApi.listCharacterPoses(characterId).then(records => {
      if (!active) return;
      setItems(records);
      openLinked(records);
    }).catch(() => { if (active) setError("저장한 포즈 목록을 불러오지 못했습니다."); });
    return () => { active = false; };
  }, [characterId, retry]);

  async function save(explicit: boolean) {
    const active = snapshot();
    if (!active || !items || pending.current) throw new Error("포즈 편집기를 확인하세요.");
    const { stage, current } = active;
    const settings = poseSettings(current, name);
    const existing = matchingPose(items, current, settings, explicit);
    setStatus("");
    setError("");
    if (existing) {
      select(existing);
      if (explicit) setStatus("이미 저장된 포즈입니다.");
      return existing.files.png;
    }
    pending.current = true;
    setSaving(true);
    if (explicit) onBusy(true);
    try {
      const record = await storePose(frameflowApi, characterId, settings, stage);
      setItems(all => [record, ...(all ?? []).filter(item => item.id !== record.id)]);
      select(record);
      setStatus("PNG, GLB, Blender 파일을 저장했습니다.");
      window.dispatchEvent(new Event("frameflow:workspace-changed"));
      return record.files.png;
    } finally {
      pending.current = false;
      setSaving(false);
      if (explicit) onBusy(false);
    }
  }

  const busy = saving || !items;
  const panel = <section className="pose-library" aria-label="캐릭터 포즈 보관함">
    <div className="pose-library-row">
      <strong>저장한 포즈</strong>
      <NativeSelect aria-label="저장한 포즈" disabled={disabled || busy || !items?.length}
        value={selectedId} onChange={event => {
          const record = items?.find(item => item.id === event.target.value);
          if (record) open(record);
        }}>
        <option value="" disabled>{!items ? "불러오는 중…" : items.length ? "포즈 선택" : "저장한 포즈 없음"}</option>
        {items?.map(item => <option key={item.id} value={item.id}>
          {item.document.name} · {new Date(item.created_at).toLocaleString("ko-KR")}
        </option>)}
      </NativeSelect>
    </div>
    {selected && <div className="pose-library-files">
      <span>{selected.provider.toUpperCase()} · {selected.document.aspect}</span>
      {(["png", "glb", "blend"] as const).map(ext => <a key={ext} href={selected.files[ext].url + "?download=true"}
        aria-label={"저장한 " + ext + " 다운로드"}>{ext === "blend" ? "Blender" : ext.toUpperCase()}</a>)}
      <Button size="sm" variant="ghost" disabled={disabled || busy} onClick={() => open(selected)}>다시 불러오기</Button>
    </div>}
    <div className="pose-library-row">
      <Input aria-label="포즈 이름" maxLength={80} disabled={disabled || busy} value={name}
        onChange={e => { setName(e.target.value); setStatus(""); }} placeholder="포즈 이름 (선택)" />
      <Button size="sm" variant="secondary" disabled={disabled || busy} onClick={() => {
        void save(true).catch(err => setError(err instanceof Error ? err.message : "포즈 저장에 실패했습니다."));
      }}><CloudUpload size={15} />{saving ? "저장 중…" : "포즈 저장"}</Button>
    </div>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert" className="mannequin-warning">{error} {!items && <Button variant="ghost" size="sm"
      onClick={() => { setError(""); setRetry(n => n + 1); }}>다시 시도</Button>}</p>}
  </section>;
  return { panel, busy, savePreview: () => save(false) };
}
