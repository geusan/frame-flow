import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NumberField } from "./inspector-field";

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// The renderer reads the first bounding box. Preserve later positions and analysis metadata verbatim.
function TrackTimes({ data, update }: { data: Record<string, unknown>; update: (patch: Record<string, unknown>) => void }) {
  return <div className="track-pair">{["start_ms", "end_ms"].map((key) => {
    const label = key === "start_ms" ? "시작" : "종료";
    const start = Number(data.start_ms ?? 0);
    const end = Number(data.end_ms);
    return <div key={key}><small>{label}</small><NumberField label={label} name={key} value={data[key]}
      field={{ type: "integer", minimum: key === "end_ms" ? start + 1 : 0, maximum: key === "start_ms" && end > 0 ? end - 1 : undefined }}
      optional={!("track_id" in data)} onChange={(next) => update({ [key]: next })} /></div>;
  })}</div>;
}

function ExtraTrack({ data, update }: { data: Record<string, unknown>; update: (patch: Record<string, unknown>) => void }) {
  const positions = Array.isArray(data.positions) ? data.positions : [];
  const first = record(positions[0]) ? positions[0] : {};
  const bbox = record(first.bbox) ? first.bbox : {};
  return <>
    <Textarea aria-label="추가 자막" value={String(data.text ?? "")} onChange={(event) => update({ text: event.target.value })} />
    <TrackTimes data={data} update={update} />
    <div className="track-pair">{["x", "y", "width", "height"].map((key, index) => {
      const other = ["width", "height", "x", "y"][index];
      return <div key={key}><small>{key}</small><NumberField name={`box_${key}`} label={key}
        field={{ type: "number", minimum: 0, exclusiveMinimum: index > 1 ? 0 : undefined, maximum: Number((1 - Number(bbox[other] ?? 0)).toFixed(8)) }}
        value={bbox[key]} onChange={(next) => update({ positions: [{ ...first, bbox: { ...bbox, [key]: next } }, ...positions.slice(1)] })} /></div>;
    })}</div>
  </>;
}

export function TrackFields({ name, value, update }: { name: string; value: unknown; update: (value: unknown) => void }) {
  const [draft, setDraft] = useState("");
  const id = draft.trim();
  const entries: [string, unknown][] = Array.isArray(value)
    ? value.map((item) => [record(item) ? String(item.track_id) : String(item), item])
    : record(value) ? Object.entries(value) : [];
  const canAdd = id && !entries.some(([key]) => key === id);
  function commit(next: [string, unknown][]) {
    update(Array.isArray(value) ? next.map(([, item]) => item) : Object.fromEntries(next));
  }
  const add = () => {
    if (!canAdd) return;
    const item = name === "extra_tracks" ? { track_id: id, text: "", start_ms: 0, end_ms: 1000, positions: [{ bbox: { x: 0.1, y: 0.8, width: 0.8, height: 0.1 } }] }
      : name === "timing_overrides" ? {} : name === "text_overrides" ? "" : id;
    commit([...entries, [id, item]]);
    setDraft("");
  };
  return <div className="track-fields">
    {entries.map(([key, item], index) => {
      const replace = (next: unknown) => commit(entries.map((entry, i) => i === index ? [key, next] : entry));
      const patch = (changes: Record<string, unknown>) => replace({ ...(record(item) ? item : {}), ...changes });
      return <div key={key} className="track-item">
        <div><strong>{key}</strong><button type="button" aria-label={`${key} 삭제`} onClick={() => commit(entries.filter((_, i) => i !== index))}>삭제</button></div>
        {name === "text_overrides" && typeof item === "string" && <Textarea aria-label={`${key} 자막`} value={item} onChange={(event) => replace(event.target.value)} />}
        {name === "timing_overrides" && record(item) && <TrackTimes data={item} update={patch} />}
        {name === "extra_tracks" && record(item) && <ExtraTrack data={item} update={patch} />}
      </div>;
    })}
    <div className="inspector-string"><Input placeholder="트랙 ID" aria-label={`${name} 트랙 ID`} value={draft}
      onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") add(); }} />
      <button type="button" disabled={!canAdd} onClick={add}>추가</button></div>
  </div>;
}
