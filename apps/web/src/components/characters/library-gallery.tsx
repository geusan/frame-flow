import { useRef, useState } from "react";
import { Columns2, Crown, Grid2X2, Link2, Link2Off, Minus, Pin, Plus, RotateCcw, ScanSearch } from "lucide-react";
import Image from "next/image";
import { MediaDownloadButton } from "@/components/media/media-download-button";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { CharacterRecord } from "@/lib/api";
import { coverView, lookName, viewLabel, type SaveSettings, type View } from "./library-model";

type Camera = { zoom: number; x: number; y: number };
const fit = { zoom: 1, x: 0, y: 0 };

function Photo({ view, camera, update, label }: { view: View; camera: Camera; update: (next: Camera) => void; label: string }) {
  const drag = useRef<{ x: number; y: number } | null>(null);
  const zoom = (amount: number) => update({ ...camera, zoom: camera.zoom + amount });
  return <figure className="character-photo">
    <div className="photo-pixels" data-zoom={camera.zoom > 1} onDoubleClick={() => update(camera.zoom === 1 ? { ...fit, zoom: 2 } : fit)}
      onPointerDown={event => {
        if (camera.zoom === 1) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY };
      }}
      onLostPointerCapture={() => { drag.current = null; }}
      onPointerMove={event => {
        if (!drag.current) return;
        update({ ...camera, x: camera.x + (event.clientX - drag.current.x) / event.currentTarget.clientWidth,
          y: camera.y + (event.clientY - drag.current.y) / event.currentTarget.clientHeight });
        drag.current = { x: event.clientX, y: event.clientY };
      }}>
      <Image draggable={false} src={view.url} alt={label} width={1024} height={1536} unoptimized
        style={{ transform: `translate(${camera.x * 100}%, ${camera.y * 100}%) scale(${camera.zoom})` }} />
    </div>
    <MediaDownloadButton kind="image" artifactId={view.artifact_id} title={label} />
    <figcaption><span>{label}</span>
      <button type="button" aria-label="축소" disabled={camera.zoom <= 1} onClick={() => zoom(-0.5)}><Minus size={15} /></button>
      <button type="button" aria-label="배율 초기화" onClick={() => update(fit)}>{camera.zoom * 100}%</button>
      <button type="button" aria-label="확대" disabled={camera.zoom >= 5} onClick={() => zoom(0.5)}><Plus size={15} /></button>
    </figcaption>
  </figure>;
}

export function LibraryGallery({ character, group, save, saving, onReview }: {
  character: CharacterRecord; group: CharacterRecord[]; save: SaveSettings; saving: boolean; onReview: (view: View) => void;
}) {
  const [current, setCurrent] = useState<View>();
  const [reference, setReference] = useState<View>();
  const [other, setOther] = useState(character.id);
  const [linked, setLinked] = useState(true);
  const [cameras, setCameras] = useState([fit, fit]);
  const candidate = group.find(item => item.id === other) ?? character;
  const photos = candidate.images.filter(view => view.artifact_id !== reference?.artifact_id);
  const cover = coverView(character);
  const pins = character.library?.pinned_ids ?? [];
  const choose = (view?: View) => {
    setCurrent(view);
    setCameras(state => linked ? state : [state[0], fit]);
  };
  function update(index: number, next: Camera) {
    const limit = (next.zoom - 1) / 2;
    const clamp = (value: number) => Math.min(limit, Math.max(-limit, value));
    const bounded = { ...next, x: clamp(next.x), y: clamp(next.y) };
    setCameras(state => state.map((camera, i) => i === index || linked ? bounded : camera));
  }
  if (!character.images.length) return <div className="character-empty">저장된 사진이 없습니다.</div>;
  const pinned = current && pins.includes(current.artifact_id);
  return <div className="library-gallery">
    <div className="gallery-tools">
      {current && <Button variant="secondary" size="sm" onClick={() => { setReference(undefined); setOther(character.id); setCurrent(undefined); setCameras([fit, fit]); }}><Grid2X2 size={14} />전체 보기</Button>}
      {!current && <span>사진을 선택해 확대하거나 대표 사진으로 지정하세요.</span>}
      {current && !reference && <>
        <Button size="sm" variant="secondary" onClick={() => onReview(current)}><ScanSearch size={15} />이 사진 검수</Button>
        <Button size="sm" variant="secondary" disabled={saving || current === cover} onClick={() => save(character.id, { cover_id: current.artifact_id })}><Crown size={14} />{current === cover ? "대표 사진" : "대표로 지정"}</Button>
        {current !== cover && <Button size="sm" variant="secondary" disabled={saving || (!pinned && pins.length >= 2)} onClick={() => save(character.id, { pinned_ids: pinned ? pins.filter(id => id !== current.artifact_id) : [...pins, current.artifact_id] })}><Pin size={14} />{pinned ? "고정 해제" : `보조 컷 고정 ${pins.length}/2`}</Button>}
      </>}
      {!reference && character.images.length > 1 && <Button variant="secondary" size="sm" onClick={() => {
        const base = current ?? cover;
        setReference(base);
        setCurrent(character.images.find(view => view !== base));
        setCameras([fit, fit]);
      }}><Columns2 size={15} />비교</Button>}
      {reference && <>
        {group.length > 1 && <NativeSelect aria-label="비교할 룩" value={candidate.id} onChange={event => {
          const item = group.find(record => record.id === event.target.value)!;
          setOther(item.id);
          const options = item.images.filter(view => view.artifact_id !== reference.artifact_id);
          choose(options.find(view => view.role === reference.role) ?? options[0]);
        }}>{group.map(item => <option key={item.id} value={item.id} disabled={!item.images.some(view => view.artifact_id !== reference.artifact_id)}>{lookName(item)}</option>)}</NativeSelect>}
        <Button variant="secondary" size="sm" aria-pressed={linked} onClick={() => {
          if (!linked) setCameras([cameras[0], cameras[0]]);
          setLinked(!linked);
        }}>{linked ? <Link2 size={15} /> : <Link2Off size={15} />}확대 연동 {linked ? "켜짐" : "꺼짐"}</Button>
        <Button variant="ghost" size="icon-sm" aria-label="비교 배율 초기화" onClick={() => setCameras([fit, fit])}><RotateCcw size={15} /></Button>
      </>}
    </div>
    {!current ? <div className="character-sheet" data-count={character.images.length}>
      {character.images.map(view => <figure key={view.artifact_id}>
        <button type="button" onClick={() => choose(view)}><Image src={view.url} alt={viewLabel(view)} width={380} height={570} unoptimized />
          <span>{view === cover && <Crown aria-label="대표" size={13} />}{pins.includes(view.artifact_id) && <Pin aria-label="고정" size={13} />}{viewLabel(view)}</span>
        </button>
        <MediaDownloadButton kind="image" artifactId={view.artifact_id} title={viewLabel(view)} />
      </figure>)}
    </div> : <>
      <div className="character-viewer">
        {reference && <Photo view={reference} camera={cameras[0]} update={next => update(0, next)} label={`기준 · ${lookName(character)} · ${viewLabel(reference)}`} />}
        <Photo view={current} camera={cameras[1]} update={next => update(1, next)} label={`${lookName(candidate)} · ${viewLabel(current)}`} />
      </div>
      <div className="character-filmstrip">{photos.map(view => <button key={view.artifact_id} aria-pressed={view === current} onClick={() => choose(view)}><Image src={view.url} width={54} height={64} alt={viewLabel(view)} unoptimized /></button>)}</div>
    </>}
  </div>;
}
