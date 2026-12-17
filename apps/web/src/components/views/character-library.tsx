"use client";

import { useCallback, useEffect, useState } from "react";
import { ContactRound, Images, SearchX } from "lucide-react";
import Image from "next/image";
import { CharacterCreator } from "@/components/characters/character-creator";

import { CharacterDetail } from "@/components/characters/character-detail";
import { characterGroups, coverView, identityName, lookName, supportingViews, trainingLabels, viewLabel } from "@/components/characters/library-model";
import { SearchField } from "@/components/shared/search-field";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { frameflowApi, type CharacterRecord, type CharacterLibrarySettings } from "@/lib/api";

function CharacterCard({ group, item, onOpen }: { group: CharacterRecord[]; item: CharacterRecord; onOpen: (id: string) => void }) {
  const name = identityName(group[0]);
  const cover = coverView(item)?.url ?? item.cover_url;
  const status = item.lora?.status ?? "UNTRAINED";
  return <button type="button" className="character-card" aria-haspopup="dialog" onClick={() => onOpen(item.id)}
    aria-label={`${name} · ${lookName(item)} 상세 보기`}>
    <span className="character-card-cover">
      {cover ? <Image src={cover} alt="" width={480} height={600} unoptimized /> : <ContactRound size={42} />}
      <span className="character-photo-count"><Images size={14} />{item.image_count}장</span>
      <span className="character-samples">{supportingViews(item).map(view =>
        <Image key={view.artifact_id} src={view.url} width={56} height={64} alt={viewLabel(view)} unoptimized />)}
      </span>
    </span>
    <span className="character-card-caption">
      <strong>{name}</strong>
      <span>{lookName(item)}{group.length > 1 && <b> · 룩 {group.length}개</b>}</span>
      <small data-status={status}>LoRA {trainingLabels[status]}</small>
    </span>
  </button>;
}

export function CharacterLibrary({ selectedCharacterId, onOpenCharacter, onCloseCharacter }: { selectedCharacterId?: string; onOpenCharacter: (id: string) => void; onCloseCharacter: () => void }) {
  const [characters, setCharacters] = useState<CharacterRecord[]>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    frameflowApi.listCharacters().then(items => { if (active) setCharacters(items); })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [attempt]);

  const changeCharacter = useCallback((id: string, changes: Partial<CharacterRecord>) => {
    setCharacters(current => current?.map(item => item.id === id ? { ...item, ...changes } : item));
  }, []);
  const updateSettings = useCallback(async (id: string, patch: Partial<CharacterLibrarySettings>) => {
    const owner = characters?.find(item => item.id === id)?.library?.parent_id ?? id;
    const library = await frameflowApi.editCharacterLibrary(id, patch.profile ? { ...patch, profile_owner_id: owner } : patch);
    setCharacters(current => current?.map(item => {
      if (item.id === id) return { ...item, library };
      if (patch.profile && item.library && (item.library.parent_id ?? item.id) === owner) {
        return { ...item, library: { ...item.library, profile: library.profile } };
      }
      return item;
    }));
  }, [characters]);

  const pending = characters?.filter(item => ["IN_QUEUE", "IN_PROGRESS"].includes(item.lora?.status ?? "")).map(item => item.id).join(",");
  const [pollError, setPollError] = useState(false);
  useEffect(() => {
    if (!pending) return;
    let active = true;
    let timer: number;
    const poll = async () => {
      const results = await Promise.allSettled(pending.split(",").map(id => frameflowApi.getCharacterLoraTraining(id)));
      if (!active) return;
      setPollError(results.some(result => result.status === "rejected"));
      for (const result of results) if (result.status === "fulfilled") {
        const state = result.value;
        changeCharacter(state.character_id, { lora: { ...state, artifact_id: state.lora_artifact_id } });
      }
      timer = window.setTimeout(poll, 5000);
    };
    timer = window.setTimeout(poll, 4000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [pending, changeCharacter]);

  if (error) return <div className="character-empty" role="alert">{error}<Button variant="secondary" onClick={() => { setError(""); setAttempt(n => n + 1); }}>다시 시도</Button></div>;
  if (!characters) return <div className="view-page character-grid" aria-label="캐릭터 불러오는 중" aria-busy="true">{[1,2,3,4].map(n => <div className="character-placeholder" key={n} />)}</div>;
  const groups = characterGroups(characters);
  const normalized = query.trim().toLowerCase();
  const visible = groups.flatMap(group => {
    const item = group.find(c => {
      const status = c.lora?.status ?? "UNTRAINED";
      return (!filter || filter === status || (filter === "pending" && ["IN_PROGRESS", "IN_QUEUE"].includes(status)))
        && [identityName(group[0]), c.name, lookName(c), c.synopsis, c.id].join(" ").toLowerCase().includes(normalized);
    });
    return item ? [{ group, item }] : [];
  });
  const selected = characters.find(item => item.id === selectedCharacterId);
  return <div className="view-page character-library">
    <div className="character-toolbar">
      <div><strong>내 캐릭터</strong><span>{groups.length}명 · 룩 {characters.length}개</span></div>
      <SearchField className="character-search" value={query} type="search" onChange={event => setQuery(event.target.value)} placeholder="이름, 룩, 프롬프트 검색" aria-label="캐릭터 검색" />
      <NativeSelect aria-label="LoRA 학습 상태" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="">모든 학습 상태</option><option value="UNTRAINED">미학습</option><option value="pending">대기 · 학습 중</option>
        <option value="READY">학습 완료</option><option value="FAILED">실패</option><option value="CANCELLED">취소됨</option>
      </NativeSelect>
      <CharacterCreator characters={characters} onRefresh={setCharacters} onOpenCharacter={onOpenCharacter} />
    </div>
    {pending && pollError && <p role="status">학습 상태를 다시 확인하고 있습니다.</p>}
    {selectedCharacterId && !selected && <div className="character-empty">캐릭터를 찾을 수 없습니다.<Button onClick={onCloseCharacter}>목록으로</Button></div>}
    {visible.length ? <div className="character-grid">{visible.map(({group, item}) => <CharacterCard key={group[0].id} group={group} item={item} onOpen={onOpenCharacter} />)}</div>
      : characters.length ? <div className="character-empty"><SearchX />일치하는 캐릭터가 없습니다.<Button variant="secondary" onClick={() => { setQuery(""); setFilter(""); }}>검색 초기화</Button></div>
      : <div className="character-empty"><ContactRound />위의 새 캐릭터 버튼을 눌러 이미지 한 장으로 첫 캐릭터를 만들어 보세요.</div>}
    {selected && <CharacterDetail key={selected.id} character={selected} characters={characters} onOpen={onOpenCharacter} onClose={onCloseCharacter}
      onSave={updateSettings} onTraining={lora => changeCharacter(selected.id, { lora })} />}
  </div>;
}
