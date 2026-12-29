"use client";

import { useEffect, useState } from "react";
import { Folder, FolderPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { frameflowApi } from "@/lib/api";
import type { StudioNodeData } from "@/lib/canvas-model";
import { canvasVideoId, videoFolders, type VideoFolder } from "./video-folders";

const folders = videoFolders(frameflowApi);

function errorText(cause: unknown) {
  return cause instanceof Error ? cause.message : "폴더 정보를 확인하지 못했습니다.";
}

export function CanvasVideoFolders({ data }: { data: StudioNodeData }) {
  const id = canvasVideoId(data);
  return id ? <VideoFolderPicker key={id} assetId={id} /> : null;
}

function VideoFolderPicker({ assetId }: { assetId: string }) {
  const [options, setOptions] = useState<VideoFolder[]>([]);
  const [current, setCurrent] = useState<VideoFolder[]>();
  const [attempt, setAttempt] = useState(0);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([folders.list(signal), folders.current(assetId, signal)]).then(([all, saved]) => {
      if (!signal.aborted) { setOptions(all); setCurrent(saved); }
    }).catch(cause => { if (!signal.aborted) setError(errorText(cause)); });
    return () => controller.abort();
  }, [assetId, attempt]);

  async function change(action: "add" | "remove", folderId?: string) {
    if (busy || !current) return;
    setBusy(true);
    setError("");
    try {
      if (!folderId && name !== null && action === "add") {
        const created = await folders.create(name, options);
        // Creation and assignment are separate requests. Keep the folder for a retry.
        setOptions(previous => [...previous, created]);
        setName(null);
        folderId = created.id;
      }
      if (folderId) setCurrent(await folders.change(assetId, folderId, action));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  return <section className="grid gap-2" aria-label="영상 폴더">
    <div className="flex items-center gap-1.5 font-semibold"><Folder size={14} />영상 폴더</div>
    {!current && !error && <small role="status">폴더 불러오는 중…</small>}
    {current && <>
      {current.length > 0 && <div className="flex flex-wrap gap-1.5" aria-live="polite">
        {current.map(item => <span key={item.id} className="inline-flex max-w-full items-center gap-1 rounded-md bg-[var(--brand-soft)] pl-2 text-[var(--brand-deep)]">
          <span className="truncate" title={item.name}>{item.name}</span>
          <Button type="button" size="icon-sm" variant="ghost" disabled={busy} aria-label={`${item.name}에서 이 영상 빼기`}
            onClick={() => void change("remove", item.id)}><X size={13} /></Button>
        </span>)}
      </div>}
      {name === null ?
        <NativeSelect aria-label="영상 폴더 선택" className="w-full min-w-0 truncate" value="" disabled={busy}
          onChange={event => {
            const id = event.target.value;
            if (id === "new") setName("");
            else if (id) void change("add", id);
          }}>
          <option value="" disabled>{busy ? "저장 중…" : "폴더에 추가…"}</option>
          <option value="new">＋ 새 폴더 만들기</option>
          {options.filter(item => !current.some(saved => saved.id === item.id)).map(item =>
            <option key={item.id} value={item.id}>{item.name}</option>)}
        </NativeSelect>
      : <form className="grid gap-1.5" onSubmit={event => { event.preventDefault(); void change("add"); }}>
        <Input autoFocus aria-label="새 폴더 이름" placeholder="예) 호국소녀 완성본" maxLength={120} disabled={busy}
          value={name} onChange={event => setName(event.target.value)} />
        <div className="flex justify-end gap-1">
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setName(null); setError(""); }}>취소</Button>
          <Button type="submit" size="sm" disabled={busy || !name.trim()}><FolderPlus size={14} />만들고 추가</Button>
        </div>
      </form>}
      <small>현재 영상에만 적용됩니다. Videos의 모음과 YouTube 업로드에서 확인하세요.</small>
    </>}
    {error && <div role="alert">{error} <Button type="button" variant="ghost" size="sm" disabled={busy}
      onClick={() => { setError(""); setCurrent(undefined); setAttempt(value => value + 1); }}>새로고침</Button></div>}
  </section>;
}
