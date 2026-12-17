"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  FolderPlus,
  Grid2X2,
  Link2,
  List,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { LibraryPagination } from "@/components/shared/library-pagination";
import { LIBRARY_PAGE_SIZE, useLibraryPage } from "@/lib/use-library-page";
import { ReferencePreview, ResultLinks } from "@/features/references/reference-preview";
import { SearchField } from "@/components/shared/search-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { frameflowApi, type InspectResult, type ReferenceRecord } from "@/lib/api";

const rightsLabel: Record<string, string> = {
  owned: "Owned",
  licensed: "Licensed",
  creative_commons: "CC",
  analysis_only: "Analysis only",
  unknown: "Unknown",
};

export function ReferenceLibrary({ allowFormatExtraction = true, autoRefresh = false, initialSearch }: {
  allowFormatExtraction?: boolean;
  autoRefresh?: boolean;
  initialSearch?: string;
}) {
  const [initial] = useState(() => new URLSearchParams(initialSearch));
  const container = useRef<HTMLDivElement>(null);
  const selected = useRef(initial.get("selected"));
  const [query, setQuery] = useState(initial.get("q") ?? "");
  const [creator, setCreator] = useState(initial.get("creator") ?? "");
  const [collection, setCollection] = useState(initial.get("collection") ?? "");
  const [analysis, setAnalysis] = useState(initial.get("analysis")?.match(/^(with|without)$/)?.[0] ?? "all");
  const [rightsFilter, setRightsFilter] = useState(initial.get("rights") ?? "all");
  const [statusFilter, setStatusFilter] = useState(initial.get("status") ?? "all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showImport, setShowImport] = useState(false);
  const [layout, setLayout] = useState<"grid" | "list">(initial.get("view") === "list" ? "list" : "grid");
  const [sourceUrls, setSourceUrls] = useState("");
  const [rightsBasis, setRightsBasis] = useState<ReferenceRecord["rights_basis"]>("analysis_only");
  const [inspecting, setInspecting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [inspection, setInspection] = useState<InspectResult[]>([]);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const fetchPage = useCallback((offset: number, signal: AbortSignal) => frameflowApi.referencePage({
    q: query, creator, collection, analysis, rights: rightsFilter, status: statusFilter, offset, limit: LIBRARY_PAGE_SIZE,
  }, signal), [query, creator, collection, analysis, rightsFilter, statusFilter]);
  const filters = { q: query, creator, collection, analysis, rights: rightsFilter, status: statusFilter };
  const initialPage = Math.max(0, (Number(initial.get("page")) || 1) - 1);
  const listing = useLibraryPage(JSON.stringify(filters), fetchPage, autoRefresh, Number.isSafeInteger(initialPage) ? initialPage : 0);
  const { loading, reload: loadReferences } = listing;
  const filtered = listing.data?.items ?? [];

  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value && !(["analysis", "rights", "status"].includes(name) && value === "all")) params.set(name, value);
  }
  if (layout === "list") params.set("view", layout);
  if (listing.page > 0) params.set("page", String(listing.page + 1));
  const search = params.toString();
  const standalone = initialSearch !== undefined;
  useEffect(() => {
    if (!standalone || window.location.pathname !== "/references") return;
    const url = "/references" + (search ? "?" + search : "");
    if (url !== location.pathname + location.search) window.history.replaceState(null, "", url);
  }, [standalone, search]);
  useEffect(() => {
    if (loading || !selected.current) return;
    document.getElementById("ref-" + selected.current)?.scrollIntoView({ block: "center" });
    selected.current = null;
  }, [loading]);

  const inspect = async () => {
    setInspecting(true);
    setInspectError(null);
    try {
      const urls = sourceUrls.split("\n").map((url) => url.trim()).filter(Boolean);
      if (!urls.length) throw new Error("검사할 URL을 한 개 이상 입력하세요.");
      setInspection(await frameflowApi.inspectReferences(urls));
    } catch (error) {
      setInspectError(error instanceof Error ? error.message : "Metadata inspection failed");
    } finally {
      setInspecting(false);
    }
  };

  const importInspected = async () => {
    setImporting(true);
    setInspectError(null);
    try {
      for (const metadata of inspection) await frameflowApi.importReference(metadata, rightsBasis);
      loadReferences();
      setInspection([]);
      setShowImport(false);
    } catch (error) {
      setInspectError(error instanceof Error ? error.message : "Reference import failed");
    } finally {
      setImporting(false);
    }
  };

  const extractSelectedFormat = async () => {
    if (!selectedIds.length) return;
    setExtracting(true);
    setInspectError(null);
    try {
      const referenceSet = await frameflowApi.createReferenceSet(`Canvas references ${new Date().toLocaleString("ko-KR")}`, selectedIds);
      await frameflowApi.extractFormat(referenceSet.id, `Extracted format ${new Date().toLocaleDateString("ko-KR")}`);
      setSelectedIds([]);
    } catch (error) {
      setInspectError(error instanceof Error ? error.message : "Format extraction failed");
    } finally {
      setExtracting(false);
    }
  };

  const facets = listing.data?.facets;
  const hasFilters = Boolean(query || creator || collection || statusFilter !== "all" || rightsFilter !== "all" || analysis !== "all");
  const reset = () => {
    setQuery("");
    setCreator("");
    setCollection("");
    setStatusFilter("all");
    setRightsFilter("all");
    setAnalysis("all");
  };

  return (
    <div className="view-page ref-library" ref={container}>
      <div className="ref-heading">
        <div>
          <h2>Reference Library <span>{listing.data?.total?.toLocaleString()}</span></h2>
          <p>원본은 분석에만 사용하고, 생성 단계에는 추출한 포맷만 전달합니다.</p>
        </div>
        <div className="ref-actions">
          <Button type="button" variant="secondary" size="icon" aria-label="Refresh" onClick={loadReferences} disabled={loading}><RefreshCw size={15} /></Button>
          {allowFormatExtraction && <Button type="button" variant="secondary" onClick={() => void extractSelectedFormat()} disabled={!selectedIds.length || extracting}><FolderPlus size={14} /> {extracting ? "Extracting…" : "Extract format (" + selectedIds.length + ")"}</Button>}
          <Button type="button" onClick={() => setShowImport(true)}><Plus size={15} /> Add references</Button>
        </div>
      </div>
      <div className="ref-filters">
        <SearchField type="search" aria-label="Search title or creator" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title or creator…" />
        <NativeSelect aria-label="Channel" value={creator} onChange={event => setCreator(event.target.value)}>
          <option value="">All channels</option>
          {(facets?.creators ?? [creator]).filter(Boolean).map(name => <option key={name}>{name}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="Collection" value={collection} onChange={event => setCollection(event.target.value)}>
          <option value="">All collections</option>
          {(facets?.collections ?? [collection]).filter(Boolean).map(name => <option key={name}>{name}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="Analysis results" value={analysis} onChange={event => setAnalysis(event.target.value)}>
          <option value="all">All results</option><option value="with">With results</option><option value="without">No results</option>
        </NativeSelect>
        <NativeSelect aria-label="Rights" value={rightsFilter} onChange={event => setRightsFilter(event.target.value)}>
          <option value="all">All rights</option>
          {Object.entries(rightsLabel).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="Status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
          <option value="all">Any status</option><option value="ready">Ready</option><option value="processing">Processing</option><option value="analyzed">Analyzed</option>
        </NativeSelect>
        {hasFilters && <Button variant="ghost" size="icon" aria-label="Clear filters" title="Clear filters" onClick={reset}><X size={15} /></Button>}
        <div className="ref-view-switch" role="group" aria-label="Layout">
          <Button variant="ghost" size="icon" aria-pressed={layout === "grid"} aria-label="Grid" onClick={() => setLayout("grid")}><Grid2X2 size={15} /></Button>
          <Button variant="ghost" size="icon" aria-pressed={layout === "list"} aria-label="List" onClick={() => setLayout("list")}><List size={16} /></Button>
        </div>
      </div>
      {(listing.error || inspectError) && !showImport && <div className="inspect-error" role="alert">{listing.error || inspectError}</div>}
      <div className={"ref-items ref-" + layout} aria-busy={loading}>
        {filtered.map(item => (
          <article className="ref-item" key={item.id} id={"ref-" + item.id}>
            <ReferencePreview item={item} search={search} />
            {allowFormatExtraction && <Checkbox className="absolute left-2 top-2 border-white/70 bg-black/35" checked={selectedIds.includes(item.id)} onCheckedChange={(checked) => setSelectedIds(current => checked === true ? [...current, item.id] : current.filter(id => id !== item.id))} aria-label={"Select " + item.title} />}
            <div className="ref-item-info">
              <h3 title={item.title}>{item.title}</h3>
              <button type="button" className="ref-channel" onClick={() => setCreator(item.creator)}>{item.creator}</button>
            </div>
            <div className="ref-item-meta">
              <span title={item.allow_generation_input ? "Generation enabled" : "Analysis only"}><ShieldCheck size={13} />{rightsLabel[item.rights_basis]}</span>
              {item.analyses?.length ? <ResultLinks item={item} search={search} /> : <span className="ref-status">{item.status === "processing" ? "Processing" : item.status === "analyzed" ? "Analyzed" : "Ready"}</span>}
            </div>
          </article>
        ))}
      </div>
      {loading && <p className="experiment-history-state" role="status">Loading references…</p>}
      {!loading && !listing.error && !filtered.length && <div className="ref-empty"><p>{hasFilters ? "조건에 맞는 영상이 없습니다." : "저장된 레퍼런스가 없습니다."}</p>{hasFilters && <Button variant="secondary" onClick={reset}>Clear filters</Button>}</div>}
      <LibraryPagination page={listing.page} total={listing.data?.total} loading={loading} onPageChange={page => { listing.setPage(page); container.current?.scrollTo({ top: 0 }); }} />

      <Dialog open={showImport} onOpenChange={setShowImport}>
        {showImport && (
          <DialogContent className="modal-card import-modal" overlayClassName="modal-backdrop">
            <div className="modal-heading">
              <div><DialogTitle asChild><h2>Add references</h2></DialogTitle><DialogDescription asChild><p>URL을 검사한 뒤 권리 범위와 가져올 자산을 선택합니다.</p></DialogDescription></div>
              <DialogClose asChild><Button variant="secondary" size="icon" type="button" aria-label="Close add references"><X size={16} /></Button></DialogClose>
            </div>
            <div className="import-tabs"><span className="active"><Link2 size={14} /> URL</span></div>
            <label className="url-textarea">
              <span>Source URLs</span>
              <Textarea value={sourceUrls} onChange={(event) => setSourceUrls(event.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
              <small>한 줄에 URL 하나 · 사설 IP와 로컬 파일 접근은 차단됩니다.</small>
            </label>
            <label className="field-label"><span>Rights basis</span><NativeSelect value={rightsBasis} onChange={(event) => setRightsBasis(event.target.value as ReferenceRecord["rights_basis"])}><option value="analysis_only">Analysis only</option><option value="owned">Owned</option><option value="licensed">Licensed</option><option value="creative_commons">Creative Commons</option><option value="unknown">Unknown</option></NativeSelect></label>
            {inspectError && <div className="inspect-error">{inspectError} · API가 꺼져 있다면 <code>make dev-api</code>를 실행하세요.</div>}
            {inspection.length > 0 && <div className="inspection-results">{inspection.map((item) => <div key={item.canonical_url}><span className="inspection-thumb"><Play size={12} /></span><span><strong>{item.title}</strong><small>{Math.round(item.duration_ms / 1000)}s · {item.width}×{item.height} · {(item.estimated_bytes / 1_000_000).toFixed(1)} MB</small></span>{item.duplicate_reference_id ? <Badge variant="warning">Duplicate</Badge> : <CheckCircle2 size={14} />}</div>)}</div>}
            <div className="rights-notice"><ShieldCheck size={17} /><span><strong>Analysis-only by default</strong><small>가져온 원본 프레임·음원은 생성 단계에서 사용할 수 없습니다.</small></span><ExternalLink size={13} /></div>
            <div className="modal-actions"><DialogClose asChild><Button variant="secondary" type="button">Cancel</Button></DialogClose><Button type="button" onClick={() => void (inspection.length ? importInspected() : inspect())} disabled={inspecting || importing}>{inspecting ? "Inspecting…" : importing ? "Importing media…" : inspection.length ? "Import references" : "Inspect metadata"} <span>→</span></Button></div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
