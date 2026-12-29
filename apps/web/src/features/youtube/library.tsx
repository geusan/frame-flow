import { useCallback, useEffect, useRef, useState } from "react";
import { CloudUpload, FileVideo, Folder, Plus } from "lucide-react";
import { mediaTimestamp } from "@/components/assets/library-model";
import { videoFolders, type VideoFolder } from "@/components/assets/video-folders";
import { LibraryPagination } from "@/components/shared/library-pagination";
import { SearchField } from "@/components/shared/search-field";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { frameflowApi, type ArtifactListItem } from "@/lib/api";
import { LIBRARY_PAGE_SIZE, useLibraryPage } from "@/lib/use-library-page";
import { message } from "./model";
import styles from "./youtube.module.css";

export function canUpload(asset: ArtifactListItem) {
  return ["Video", "FinalVideo"].includes(asset.type) && asset.content_type.startsWith("video/")
    && !["canvas_url_import", "reference_account_ingest"].includes(asset.source);
}

const folders = videoFolders(frameflowApi);

type LibraryProps = { onSelect: (id: string) => void } & (
  | { recent: true; folderId?: never; onFolderChange?: never }
  | { recent?: false; folderId: string; onFolderChange: (id: string) => void }
);

export function VideoLibrary({ recent, onSelect, folderId, onFolderChange }: LibraryProps) {
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<VideoFolder[]>();
  const [folderError, setFolderError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const page = useLibraryPage(JSON.stringify([query, folderId]), useCallback((offset, signal) => frameflowApi.assetLibraryPage({
    types: "Video,FinalVideo", view: "all", grouped: false, sort: "newest", tag: "", q: query.trim(),
    collection_id: folderId, limit: recent ? 12 : LIBRARY_PAGE_SIZE, offset,
  }, signal), [query, recent, folderId]));
  const items = page.data?.items.filter(canUpload).slice(0, recent ? 4 : undefined);
  const { reload } = page;
  useEffect(() => {
    if (recent) return;
    const controller = new AbortController();
    folders.list(controller.signal).then(list => {
      if (!controller.signal.aborted) { setOptions(list); setFolderError(""); }
    }).catch(cause => { if (!controller.signal.aborted) setFolderError(message(cause)); });
    const refresh = () => { setAttempt(value => value + 1); reload(); };
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.removeEventListener("focus", refresh); };
  }, [recent, attempt, reload]);

  async function pick(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("video/")) { setError("동영상 파일을 선택하세요."); return; }
    setBusy(true);
    setError("");
    try {
      const uploaded = await frameflowApi.uploadArtifact(file);
      if (uploaded.type !== "Video") throw new Error("지원하는 동영상 파일인지 확인해 주세요.");
      window.dispatchEvent(new Event("frameflow:workspace-changed"));
      onSelect(uploaded.artifact_id);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  return <>
    <div className={styles.heading}>
      <h2>{recent ? "최근 작업 영상" : "업로드할 영상 선택"}</h2>
      <div className={`${styles.row} ${styles.libraryTools}`}>
        {!recent && <label className={styles.folderFilter}>
          <Folder size={15} aria-hidden />
          <NativeSelect aria-label="영상 폴더" value={folderId} onChange={event => onFolderChange(event.target.value)}>
            <option value="">모든 영상</option>
            {!folderId && options?.length === 0 && <option disabled>캔버스에서 영상 폴더를 만들어 보세요</option>}
            {folderId && !options?.some(item => item.id === folderId) &&
              <option value={folderId} disabled>{options || folderError ? "폴더 확인 필요" : "폴더 불러오는 중…"}</option>}
            {options?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </NativeSelect>
        </label>}
        {!recent && <SearchField value={query} onChange={e => setQuery(e.target.value)} maxLength={240} placeholder="내 영상 검색" aria-label="내 영상 검색" />}
        <input ref={input} type="file" accept="video/*" hidden onChange={e => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        <Button variant="secondary" onClick={() => input.current?.click()} disabled={busy}><Plus size={15} />{busy ? "저장 중…" : "영상 파일 추가"}</Button>
      </div>
    </div>
    {folderError && <p className={styles.error} role="alert">폴더를 불러오지 못했습니다. {folderError}
      <Button variant="secondary" onClick={() => setAttempt(value => value + 1)}>다시 시도</Button>
    </p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {page.error && <p className={styles.error} role="alert">{page.error} <Button variant="secondary" onClick={page.reload}>다시 시도</Button></p>}
    {page.loading && <p className={styles.empty} role="status">내 영상을 불러오는 중…</p>}
    {items && !items.length && <div className={styles.empty}>
      <FileVideo size={30} strokeWidth={1.5} />
      <strong>이 목록에 업로드할 영상이 없습니다.</strong>
      {folderId ? <Button variant="secondary" onClick={() => { setQuery(""); onFolderChange(""); }}>모든 영상 보기</Button>
        : <p>영상을 새로 생성하거나 직접 제작한 파일을 추가하세요.</p>}
    </div>}
    <div className={styles.grid}>
      {items?.map(item => <article className={styles.card} key={item.id}>
        <button type="button" className={styles.asset} disabled={busy} onClick={() => onSelect(item.id)} aria-label={`${item.title} 업로드 준비`}>
          <span className={styles.thumbnail}>
            <video src={item.url} preload="metadata" playsInline muted />
            {item.duration_ms > 0 && <span>{mediaTimestamp(Math.round(item.duration_ms / 1000))}</span>}
          </span>
          <strong title={item.title}>{item.title}</strong>
        </button>
        {!recent && item.collections.length > 0 && <div className={styles.folderLabels}>
          {item.collections.map(folder => <button type="button" key={folder.id} title={folder.name}
            aria-label={`폴더 보기 · ${folder.name}`} onClick={() => onFolderChange(folder.id)}>
            <Folder size={12} aria-hidden /><span>{folder.name}</span>
          </button>)}
        </div>}
        <div className={styles.actions}>
          <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString("ko-KR")}</time>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => onSelect(item.id)}><CloudUpload size={15} />업로드 준비</Button>
        </div>
      </article>)}
    </div>
    {!recent && page.data && page.data.total > LIBRARY_PAGE_SIZE &&
      <LibraryPagination page={page.page} total={page.data.total} loading={page.loading} onPageChange={page.setPage} />}
  </>;
}
