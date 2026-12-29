"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Archive, ArchiveRestore, ExternalLink, GitBranch, SquarePlay, Star, X } from "lucide-react";
import { frameflowApi, type AssetCollection, type AssetLibraryChanges, type AssetLibraryDetail, type AssetLibraryExtent, type AssetLibraryItem, type AssetLibraryRole } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { assetLibraryHref, extentLabel, parseAssetTags, ROLE_LABELS } from "./library-model";
import styles from "./library.module.css";

export function AssetLibraryInspector({ id, revision, collections, onClose, onChange, onStack, onInspect }: {
  id: string;
  revision: number;
  collections: AssetCollection[];
  onClose: () => void;
  onChange: (ids: string[], changes: AssetLibraryChanges) => Promise<void>;
  onStack: (asset: AssetLibraryItem) => void;
  onInspect?: (asset: AssetLibraryItem) => void;
}) {
  const [activeId, setActiveId] = useState(id);
  const [state, setState] = useState<{ key: string; detail?: AssetLibraryDetail; error?: string }>();
  const key = `${activeId}:${revision}`;
  useEffect(() => {
    const controller = new AbortController();
    frameflowApi.assetLibraryDetail(activeId, controller.signal)
      .then((detail) => { if (!controller.signal.aborted) setState({ key, detail }); })
      .catch((error) => { if (!controller.signal.aborted) setState({ key, error: error instanceof Error ? error.message : "자산 정보를 불러오지 못했습니다." }); });
    return () => controller.abort();
  }, [activeId, key]);
  const current = state?.key === key ? state : undefined;
  return <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
    <SheetContent className={styles.inspector}>
      <div className={styles.inspectorHeader}><SheetTitle>자산 정리</SheetTitle><SheetClose asChild><Button variant="ghost" size="icon" aria-label="자산 정리 닫기"><X size={18} /></Button></SheetClose></div>
      <SheetDescription className={styles.inspectorDescription}>이름과 분류를 정리하고, 사용한 소재와 파생 결과를 확인하세요.</SheetDescription>
      {!current && <div className={styles.inspectorLoading} aria-label="자산 정보를 불러오는 중" />}
      {current?.error && <p className={styles.error} role="alert">{current.error}<Button variant="secondary" onClick={onClose}>닫기</Button></p>}
      {current?.detail && <AssetEditor key={key} detail={current.detail} collections={collections} onChange={onChange} onRelated={setActiveId} onStack={onStack} onInspect={onInspect} onClose={onClose} />}
    </SheetContent>
  </Sheet>;
}

function AssetEditor({ detail, collections, onChange, onRelated, onStack, onInspect, onClose }: {
  detail: AssetLibraryDetail;
  collections: AssetCollection[];
  onChange: (ids: string[], changes: AssetLibraryChanges) => Promise<void>;
  onRelated: (id: string) => void;
  onStack: (asset: AssetLibraryItem) => void;
  onInspect?: (asset: AssetLibraryItem) => void;
  onClose: () => void;
}) {
  const asset = detail.asset;
  const [title, setTitle] = useState(asset.custom_title ?? "");
  const [role, setRole] = useState(asset.role_override ?? "");
  const [extent, setExtent] = useState(asset.extent_override ?? "");
  const [tags, setTags] = useState(asset.tags.join(", "));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async (changes: AssetLibraryChanges) => {
    setBusy(true);
    setError("");
    try { await onChange([asset.id], changes); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "변경을 저장하지 못했습니다. 다시 시도해 주세요."); }
    finally { setBusy(false); }
  };
  return <div className={styles.inspectorBody}>
    <div className={styles.detailPreview}>
      {asset.type === "Image"
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={asset.url} alt={asset.title} />
        : asset.type === "Audio" ? <audio controls preload="metadata" src={asset.url} aria-label={`${asset.title} 재생`} />
          : <video controls preload="metadata" src={asset.url} playsInline />}
    </div>
    <div className={styles.detailActions}>
      <Button variant={asset.preferred ? "default" : "secondary"} disabled={busy} onClick={() => void save({ preferred: !asset.preferred })}><Star size={14} fill={asset.preferred ? "currentColor" : "none"} /> {asset.preferred ? "대표 선택 해제" : "대표로 선택"}</Button>
      <Button variant="secondary" disabled={busy} onClick={() => void save({ archived: !asset.archived })}>{asset.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}{asset.archived ? "보관 해제" : "보관"}</Button>
      <Button variant="ghost" asChild><Link href={assetLibraryHref(asset)} onClick={onClose}><ExternalLink size={14} /> 상세 열기</Link></Button>
      {["Video", "FinalVideo"].includes(asset.type) && asset.source !== "canvas_url_import" &&
        <Button variant="secondary" asChild><Link href={`/youtube?asset=${encodeURIComponent(asset.id)}`}><SquarePlay size={14} /> YouTube 업로드</Link></Button>}
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <form className={styles.editor} onSubmit={(event) => { event.preventDefault(); void save({ title: title || null, role: role as AssetLibraryRole || null, extent: extent as AssetLibraryExtent || null, tags: parseAssetTags(tags), reviewed: true }); }}>
      <label>표시 이름<Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={asset.filename} maxLength={240} /></label>
      <p className={styles.hint}>원래 파일 이름: {asset.filename}</p>
      <div className={styles.editorColumns}>
        <label>용도<select value={role} onChange={(event) => setRole(event.target.value as AssetLibraryRole | "")}><option value="">자동 · {ROLE_LABELS[asset.role]}</option>{Object.entries(ROLE_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        <label>범위<select value={extent} onChange={(event) => setExtent(event.target.value as AssetLibraryExtent | "")}><option value="">자동 · {extentLabel(asset.extent, asset.type === "Image")}</option>{(["full", "segment", ...(asset.type === "Image" ? ["frame"] : []), "unknown"] as AssetLibraryExtent[]).map((value) => <option value={value} key={value}>{extentLabel(value, asset.type === "Image")}</option>)}</select></label>
      </div>
      <label>태그<Input value={tags} onChange={(event) => setTags(event.target.value)} placeholder="뉴스, 재사용, 인트로" /></label>
      <p className={styles.hint}>쉼표로 구분해 입력하세요. 태그로 검색할 수 있습니다.</p>
      <Button type="submit" disabled={busy}>{busy ? "저장 중…" : "변경 저장"}</Button>
    </form>
    <section className={styles.detailSection}><h3>모음</h3>
      <div className={styles.collectionChips}>{asset.collections.map((collection) => <span key={collection.id}>{collection.name}<button type="button" disabled={busy} onClick={() => void save({ remove_collection_id: collection.id })} aria-label={`${collection.name}에서 빼기`}><X size={12} /></button></span>)}</div>
      <label className={styles.srOnly} htmlFor="asset-add-collection">모음에 추가</label>
      <select id="asset-add-collection" value="" disabled={busy} onChange={(event) => { if (event.target.value) void save({ add_collection_id: event.target.value }); }}><option value="">모음에 추가…</option>{collections.filter((collection) => !collection.filters && !asset.collections.some((item) => item.id === collection.id)).map((collection) => <option value={collection.id} key={collection.id}>{collection.name}</option>)}</select>
    </section>
    {asset.stack_id && <section className={styles.detailSection}><h3>{asset.stack_kind === "versions" ? "버전" : "후보"} 묶음</h3><p>{asset.stack_name} · {asset.stack_size}개</p><div className={styles.detailActions}><Button variant="secondary" onClick={() => onStack(asset)}>묶음 펼치기</Button><Button variant="ghost" disabled={busy} onClick={() => void save({ unstack: true })}>이 자산을 묶음에서 꺼내기</Button></div></section>}
    {(["source", "derived"] as const).map((direction) => <section className={styles.detailSection} key={direction}>
      <h3>{direction === "source" ? "사용한 원본·소재" : "이 자산에서 만든 결과"}</h3>
      {detail.related.filter((relation) => relation.direction === direction).length === 0 && <p className={styles.hint}>기록된 연결이 없습니다.</p>}
      <div className={styles.relatedList}>{detail.related.filter((relation) => relation.direction === direction).map((relation, index) => <button type="button" key={`${relation.asset.id}:${index}`} disabled={!relation.asset.url} onClick={() => onRelated(relation.asset.id)}><GitBranch size={15} /><span><strong>{relation.asset.title}</strong><small>{relation.asset.type} · {relation.relation.replaceAll("_", " ")}</small></span></button>)}</div>
    </section>)}
    {onInspect && asset.type !== "Audio" && <Button variant="ghost" onClick={() => onInspect(asset)}><GitBranch size={14} /> 전체 생성 이력 보기</Button>}
  </div>;
}
