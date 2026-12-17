"use client";

import { useCallback, useEffect, useState } from "react";
import { Archive, ArchiveRestore, ArrowLeft, Check, Folder, FolderPlus, Layers, Plus, RefreshCw, Search, SlidersHorizontal, Tag, X } from "lucide-react";
import { frameflowApi, type ArtifactListItem, type AssetCollection, type AssetLibraryChanges, type AssetLibraryExtent, type AssetLibraryFilters, type AssetLibraryItem, type AssetLibraryRole, type AssetLibraryView } from "@/lib/api";
import { LIBRARY_PAGE_SIZE, useLibraryPage } from "@/lib/use-library-page";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LibraryPagination } from "@/components/shared/library-pagination";
import { AssetLibraryCard } from "./library-card";
import { AssetLibraryInspector } from "./library-inspector";
import { DEFAULT_LIBRARY_FILTERS, extentLabel, parseAssetTags, ROLE_LABELS } from "./library-model";
import styles from "./library.module.css";

const VIEWS: Array<{ value: AssetLibraryView; label: string }> = [
  { value: "results", label: "대표 결과" }, { value: "all", label: "전체" }, { value: "inbox", label: "정리할 항목" }, { value: "archived", label: "보관함" },
];
type Action = "collection" | "filter" | "stack" | "tags" | null;

export function AssetLibraryBrowser({ media, refreshKey = 0, onOpenAsset, onInspect }: {
  media: "images" | "videos" | "audio";
  refreshKey?: number;
  onOpenAsset: (asset: ArtifactListItem) => void;
  onInspect?: (asset: ArtifactListItem) => void;
}) {
  const [filters, setFilters] = useState<AssetLibraryFilters>(DEFAULT_LIBRARY_FILTERS);
  const [collectionId, setCollectionId] = useState("");
  const [stack, setStack] = useState<{ id: string; name: string }>();
  const [collections, setCollections] = useState<AssetCollection[]>([]);
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const [managedId, setManagedId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [undoArchive, setUndoArchive] = useState<{ ids: string[]; archived: boolean }>();
  const [action, setAction] = useState<Action>(null);
  const [actionName, setActionName] = useState("");
  const [stackKind, setStackKind] = useState<"versions" | "variants">("variants");
  const types = media === "images" ? "Image" : media === "audio" ? "Audio" : "Video,FinalVideo";
  const filterKey = JSON.stringify([types, filters, collectionId, stack?.id, refreshKey]);
  const fetchPage = useCallback((offset: number, signal: AbortSignal) => frameflowApi.assetLibraryPage({
    ...filters, types, collection_id: collectionId, stack_id: stack?.id, offset, limit: LIBRARY_PAGE_SIZE,
  }, signal), [filters, types, collectionId, stack?.id]);
  const listing = useLibraryPage(filterKey, fetchPage);
  const assets = listing.data?.items ?? [];
  const selectionKey = `${filterKey}:${listing.page}`;
  const selected = selection.key === selectionKey ? selection.ids : [];
  const counts = listing.data?.counts;
  const activeCollection = collections.find((collection) => collection.id === collectionId);
  const allSelected = assets.length > 0 && assets.every((asset) => selected.includes(asset.id));

  useEffect(() => {
    const controller = new AbortController();
    frameflowApi.assetCollections(controller.signal).then(setCollections).catch((cause) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "모음을 불러오지 못했습니다.");
    });
    return () => controller.abort();
  }, [revision]);

  const clearSelection = () => setSelection({ key: selectionKey, ids: [] });
  const toggleSelection = (id: string) => setSelection({ key: selectionKey, ids: selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id] });
  const refresh = () => { listing.reload(); setRevision((value) => value + 1); };
  const update = async (ids: string[], changes: AssetLibraryChanges) => {
    setBusy(true); setError(""); setUndoArchive(undefined);
    try {
      await frameflowApi.updateAssetLibrary(ids, changes);
      setNotice(`${ids.length}개 자산의 정리를 저장했습니다.`);
      clearSelection(); refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "변경을 저장하지 못했습니다. 다시 시도해 주세요.";
      setError(message);
      throw new Error(message);
    } finally { setBusy(false); }
  };
  const updateQuietly = (ids: string[], changes: AssetLibraryChanges) => { void update(ids, changes).catch(() => {}); };
  const archiveSelected = async () => {
    const ids = [...selected];
    const archive = filters.view !== "archived";
    try { await update(ids, { archived: archive }); setUndoArchive({ ids, archived: !archive }); setNotice(`${ids.length}개를 ${archive ? "보관했습니다. 보관함에서 다시 꺼낼 수 있습니다." : "보관함에서 꺼냈습니다."}`); }
    catch { /* The error remains visible above the library. */ }
  };
  const chooseCollection = (collection?: AssetCollection) => {
    setCollectionId(collection?.id ?? ""); setStack(undefined); setAction(null);
    setFilters(collection?.filters ?? { ...DEFAULT_LIBRARY_FILTERS, view: "all" });
  };
  const openStack = (asset: AssetLibraryItem) => {
    if (!asset.stack_id) return;
    setStack({ id: asset.stack_id, name: asset.stack_name || "묶음" });
    setCollectionId("");
    setFilters({ ...DEFAULT_LIBRARY_FILTERS, view: asset.archived ? "archived" : "all", grouped: false });
    setManagedId(undefined);
  };
  const startAction = (next: Action) => { setAction(next); setActionName(""); setError(""); };
  const submitAction = async () => {
    const name = actionName.trim();
    if (!name) return;
    setBusy(true); setError("");
    try {
      if (action === "tags") {
        await frameflowApi.updateAssetLibrary(selected, { add_tags: parseAssetTags(name) });
      } else if (action === "stack") {
        await frameflowApi.createAssetStack(selected, name, stackKind);
      } else {
        const collection = await frameflowApi.createAssetCollection(name, action === "filter" ? filters : undefined);
        setCollections((items) => [...items, collection]);
        if (action === "collection" && selected.length) await frameflowApi.updateAssetLibrary(selected, { add_collection_id: collection.id });
      }
      setNotice(action === "stack" ? "선택한 자산을 묶었습니다. 묶어 보기에서 대표 카드 하나로 표시합니다." : action === "filter" ? "현재 조건을 저장했습니다. 새 자산도 조건에 맞으면 자동으로 표시됩니다." : "정리를 저장했습니다.");
      setAction(null); clearSelection(); refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "저장하지 못했습니다. 다시 시도해 주세요."); }
    finally { setBusy(false); }
  };

  return <section className={styles.library} aria-label={`${media === "videos" ? "영상" : media === "images" ? "이미지" : "오디오"} 라이브러리`}>
    <aside className={styles.sidebar}>
      <div className={styles.sidebarHeading}><strong>모음</strong><Button variant="ghost" size="icon-sm" onClick={() => startAction("collection")} aria-label="새 모음 만들기"><Plus size={16} /></Button></div>
      <nav aria-label="자산 모음"><button type="button" className={!collectionId ? styles.activeCollection : ""} onClick={() => chooseCollection()}><Folder size={15} /> 모든 모음</button>
        {collections.filter((collection) => !collection.filters).map((collection) => <button type="button" className={collection.id === collectionId ? styles.activeCollection : ""} key={collection.id} onClick={() => chooseCollection(collection)} title={collection.name}><Folder size={15} /><span>{collection.name}</span><small>{collection.count}</small></button>)}
      </nav>
      {!collections.some((collection) => !collection.filters) && <p className={styles.sidebarHint}>한 프로젝트의 영상, 이미지, 오디오를 함께 모아두세요.</p>}
      <div className={styles.sidebarHeading}><strong>저장된 필터</strong></div>
      <nav aria-label="저장된 자산 필터">{collections.filter((collection) => collection.filters).map((collection) => <button type="button" className={collection.id === collectionId ? styles.activeCollection : ""} key={collection.id} onClick={() => chooseCollection(collection)} title={collection.name}><SlidersHorizontal size={15} /><span>{collection.name}</span></button>)}</nav>
      {!collections.some((collection) => collection.filters) && <p className={styles.sidebarHint}>자주 쓰는 검색과 분류 조건을 저장할 수 있습니다.</p>}
    </aside>
    <div className={styles.main}>
      {activeCollection && <div className={styles.context}><Folder size={17} /><strong>{activeCollection.name}</strong><span>{activeCollection.filters ? "조건에 맞는 자산이 자동으로 모입니다" : "영상·이미지·오디오 공통 모음"}</span><Button variant="ghost" size="sm" onClick={() => chooseCollection()}>모든 모음</Button></div>}
      {stack && <div className={styles.context}><Button variant="ghost" size="sm" onClick={() => { setStack(undefined); setFilters((value) => ({ ...value, grouped: true })); }}><ArrowLeft size={14} /> 목록</Button><Layers size={16} /><strong>{stack.name}</strong><span>같은 결과의 버전·후보</span></div>}
      <nav className={styles.views} aria-label="자산 보기">{VIEWS.map(({ value, label }) => <button type="button" key={value} aria-current={filters.view === value ? "page" : undefined} onClick={() => { setFilters((current) => ({ ...current, view: value })); setAction(null); }}>{label}{counts && <span>{counts[value].toLocaleString()}</span>}</button>)}</nav>
      <div className={styles.toolbar}>
        <label className={styles.search}><Search size={16} /><input value={filters.q} onChange={(event) => setFilters((current) => ({ ...current, q: event.target.value }))} maxLength={240} placeholder="이름, 파일명, 태그 검색" aria-label="자산 검색" /></label>
        <label className={styles.filter}><span className={styles.srOnly}>용도 필터</span><select value={filters.role ?? ""} onChange={(event) => setFilters((value) => ({ ...value, role: event.target.value as AssetLibraryRole || undefined }))}><option value="">모든 용도</option>{Object.entries(ROLE_LABELS).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        <label className={styles.filter}><span className={styles.srOnly}>범위 필터</span><select value={filters.extent ?? ""} onChange={(event) => setFilters((value) => ({ ...value, extent: event.target.value as AssetLibraryExtent || undefined }))}><option value="">모든 범위</option>{(["full", "segment", ...(media === "images" ? ["frame"] : []), "unknown"] as AssetLibraryExtent[]).map((value) => <option value={value} key={value}>{extentLabel(value, media === "images")}</option>)}</select></label>
        <Button variant="secondary" onClick={() => startAction("filter")} disabled={Boolean(collectionId || stack)} title={collectionId || stack ? "모든 모음에서 조건을 저장할 수 있습니다" : "현재 검색·분류 조건 저장"}>필터 저장</Button>
        <Button variant="ghost" size="icon" onClick={refresh} disabled={listing.loading} aria-label="라이브러리 새로고침"><RefreshCw size={15} /></Button>
      </div>
      <div className={styles.viewOptions}>
        <label className={styles.checkLabel}><input type="checkbox" checked={allSelected} disabled={busy || !assets.length} onChange={() => setSelection({ key: selectionKey, ids: allSelected ? [] : assets.map((asset) => asset.id) })} /> 이 페이지 선택</label>
        <span className={styles.count}>{listing.data ? `${listing.data.asset_total?.toLocaleString() ?? listing.data.total.toLocaleString()}개 자산${filters.grouped && !stack ? ` · ${listing.data.total.toLocaleString()}개 카드` : ""}` : "불러오는 중…"}</span>
        <label className={styles.checkLabel}><input type="checkbox" checked={filters.grouped} disabled={Boolean(stack)} onChange={(event) => setFilters((value) => ({ ...value, grouped: event.target.checked }))} /> 묶어 보기</label>
        <label><span className={styles.srOnly}>정렬</span><select value={filters.sort} onChange={(event) => setFilters((value) => ({ ...value, sort: event.target.value as AssetLibraryFilters["sort"] }))}><option value="newest">최신순</option><option value="oldest">오래된순</option><option value="name">이름순</option></select></label>
      </div>
      {filters.view === "results" && <p className={styles.explanation}>대표로 선택하거나 결과물로 분류한 자산입니다. {Boolean(counts?.inbox) && <button type="button" onClick={() => setFilters((value) => ({ ...value, view: "inbox" }))}>정리할 항목 {counts?.inbox.toLocaleString()}개 보기</button>}</p>}
      {filters.tag && <div className={styles.tags}><span>태그: {filters.tag}</span><Button variant="ghost" size="sm" onClick={() => setFilters((value) => ({ ...value, tag: "" }))}>태그 조건 해제</Button></div>}
      {selected.length > 0 && <div className={styles.bulkBar} aria-label="선택한 자산 정리">
        <strong>{selected.length}개 선택</strong>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void archiveSelected()}>{filters.view === "archived" ? <ArchiveRestore size={14} /> : <Archive size={14} />}{filters.view === "archived" ? "보관 해제" : "보관"}</Button>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => updateQuietly(selected, { reviewed: true })}><Check size={14} /> 검토 완료</Button>
        <label><span className={styles.srOnly}>선택한 자산 용도 변경</span><select value="" disabled={busy} onChange={(event) => { if (event.target.value) updateQuietly(selected, { role: event.target.value as AssetLibraryRole }); }}><option value="">용도 지정…</option>{Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label><span className={styles.srOnly}>선택한 자산 범위 변경</span><select value="" disabled={busy} onChange={(event) => { if (event.target.value) updateQuietly(selected, { extent: event.target.value as AssetLibraryExtent }); }}><option value="">범위 지정…</option>{(["full", "segment", ...(media === "images" ? ["frame"] : []), "unknown"] as AssetLibraryExtent[]).map((value) => <option key={value} value={value}>{extentLabel(value, media === "images")}</option>)}</select></label>
        <label><span className={styles.srOnly}>선택한 자산을 모음에 추가</span><select value="" disabled={busy} onChange={(event) => { if (event.target.value === "new") startAction("collection"); else if (event.target.value) updateQuietly(selected, { add_collection_id: event.target.value }); }}><option value="">모음에 추가…</option><option value="new">새 모음 만들기</option>{collections.filter((collection) => !collection.filters).map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}</select></label>
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => startAction("tags")}><Tag size={14} /> 태그</Button>
        <Button variant="secondary" size="sm" disabled={busy || selected.length < 2} onClick={() => startAction("stack")}><Layers size={14} /> 묶기</Button>
        {stack && <Button variant="secondary" size="sm" disabled={busy} onClick={() => updateQuietly(selected, { unstack: true })}>묶음에서 꺼내기</Button>}
        {activeCollection && !activeCollection.filters && <Button variant="ghost" size="sm" disabled={busy} onClick={() => updateQuietly(selected, { remove_collection_id: activeCollection.id })}>모음에서 빼기</Button>}
        <Button variant="ghost" size="icon-sm" onClick={clearSelection} aria-label="선택 해제"><X size={14} /></Button>
        {filters.grouped && !stack && <small>펼치지 않은 묶음은 현재 보이는 자산만 선택됩니다.</small>}
      </div>}
      {action && <form className={styles.actionForm} onSubmit={(event) => { event.preventDefault(); void submitAction(); }}>
        {action === "collection" ? <FolderPlus size={18} /> : action === "stack" ? <Layers size={18} /> : action === "tags" ? <Tag size={18} /> : <SlidersHorizontal size={18} />}
        <label><span>{action === "collection" ? "새 모음 이름" : action === "filter" ? "저장할 필터 이름" : action === "stack" ? "묶음 이름" : "추가할 태그"}</span><Input autoFocus required value={actionName} maxLength={action === "tags" ? 500 : 120} onChange={(event) => setActionName(event.target.value)} placeholder={action === "tags" ? "뉴스, 인트로" : action === "stack" ? "인트로 장면 후보" : "프로젝트 또는 작업 이름"} /></label>
        {action === "stack" && <label><span>관계</span><select value={stackKind} onChange={(event) => setStackKind(event.target.value as typeof stackKind)}><option value="variants">생성 후보</option><option value="versions">수정 버전</option></select></label>}
        <Button type="submit" disabled={busy || !actionName.trim() || ((action === "stack" || action === "tags") && !selected.length)}>{busy ? "저장 중…" : "저장"}</Button><Button variant="ghost" disabled={busy} onClick={() => setAction(null)}>취소</Button>
        {action === "stack" && <p>같은 결과의 버전이나 후보만 묶어 주세요. 원본과 추출 클립은 생성 이력으로 연결되어 있습니다.</p>}
      </form>}
      {(error || listing.error) && <div className={styles.error} role="alert">{error || listing.error}<Button variant="secondary" size="sm" onClick={() => { setError(""); refresh(); }}>다시 불러오기</Button></div>}
      {notice && <div className={styles.notice} role="status"><span>{notice}</span>{undoArchive && <Button variant="ghost" size="sm" disabled={busy} onClick={() => { const undo = undoArchive; void update(undo.ids, { archived: undo.archived }).then(() => setUndoArchive(undefined)).catch(() => {}); }}>되돌리기</Button>}<Button variant="ghost" size="icon-sm" onClick={() => { setNotice(""); setUndoArchive(undefined); }} aria-label="알림 닫기"><X size={14} /></Button></div>}
      {listing.loading && <div className={styles.grid} aria-label="자산 목록을 불러오는 중">{Array.from({ length: 6 }, (_, index) => <div className={styles.skeleton} key={index} />)}</div>}
      {!listing.loading && !listing.error && !assets.length && <div className={styles.empty}>
        <Folder size={30} strokeWidth={1.4} /><strong>{filters.view === "results" ? "선택한 결과가 아직 없습니다" : filters.view === "archived" ? "보관한 자산이 없습니다" : "조건에 맞는 자산이 없습니다"}</strong>
        <p>{filters.view === "results" ? "전체 목록에서 별을 눌러 대표를 선택하거나, 용도를 결과물로 지정하세요." : "다른 보기나 검색 조건으로 자산을 찾아보세요."}</p>
        <Button variant="secondary" onClick={() => { setFilters({ ...DEFAULT_LIBRARY_FILTERS, view: "all" }); setCollectionId(""); setStack(undefined); }}>전체 자산 보기</Button>
      </div>}
      {!listing.loading && assets.length > 0 && <div className={`${styles.grid} ${media === "audio" ? styles.audioGrid : ""}`}>{assets.map((asset) => <AssetLibraryCard key={asset.id} asset={asset} selected={selected.includes(asset.id)} busy={busy} onSelect={() => toggleSelection(asset.id)} onOpen={() => onOpenAsset({ ...asset, filename: asset.title })} onManage={() => setManagedId(asset.id)} onPrefer={() => updateQuietly([asset.id], { preferred: !asset.preferred })} onStack={() => openStack(asset)} />)}</div>}
      <LibraryPagination page={listing.page} total={listing.data?.total} loading={listing.loading} onPageChange={listing.setPage} />
    </div>
    {managedId && <AssetLibraryInspector key={managedId} id={managedId} revision={revision} collections={collections} onClose={() => setManagedId(undefined)} onChange={update} onStack={openStack} onInspect={onInspect ? (asset) => { setManagedId(undefined); onInspect(asset); } : undefined} />}
  </section>;
}
