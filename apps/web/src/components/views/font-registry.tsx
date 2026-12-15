"use client";

import { useCallback, useRef, useState } from "react";
import { Archive, ArchiveRestore, Check, CircleAlert, RefreshCw, Save, SlidersHorizontal, Type, Upload } from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { RegisteredFontPreview } from "@/components/shared/registered-font-preview";
import { FontLanguageFilter, useFontLanguageCatalog } from "@/components/shared/font-language-filter";
import { FontCatalogBrowser } from "@/components/views/font-catalog-browser";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { frameflowApi, type RegisteredFont } from "@/lib/api";
import { fontLanguageDescription } from "@/lib/fonts";

import { usePagedFonts, useFontFacets } from "@/lib/use-paged-fonts";

interface FontDraft {
  tags: string;
  displayName: string;
  licenseName: string;
  sizeAdjust: number;
  baselineShift: number;
}

function draftFor(font: RegisteredFont): FontDraft {
  return {
    tags: (font.tags ?? []).join(", "),
    displayName: font.display_name,
    licenseName: font.license_name,
    sizeAdjust: font.size_adjust,
    baselineShift: font.baseline_shift,
  };
}

function formatBytes(value: number): string {
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

export function FontRegistry() {
  const [query, setQuery] = useState("");
  const [showCatalog, setShowCatalog] = useState(false);
  const [tag, setTag] = useState("");
  const [language, setLanguage] = useState("");
  const [includePartial, setIncludePartial] = useState(false);
  const { catalog: languageCatalog, error: languageError } = useFontLanguageCatalog();
  const [page, setPage] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, FontDraft>>({});
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const listing = usePagedFonts({ q: query, tag, language, include_partial: includePartial, include_retired: true, offset: page * 12, limit: 12 });
  const facets = useFontFacets(true);
  const fonts = listing.data?.items ?? [];
  const loading = listing.loading;
  const reloadPage = listing.reload;
  const reloadFacets = facets.reload;
  const load = useCallback(() => { reloadPage(); reloadFacets(); }, [reloadPage, reloadFacets]);

  const register = useCallback(async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const font = await frameflowApi.registerFont(file);
      load();
      setSaved(font.id);
      window.setTimeout(() => setSaved((current) => current === font.id ? null : current), 1800);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "Font registration failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }, [load]);

  const save = useCallback(async (font: RegisteredFont) => {
    const draft = drafts[font.id] ?? draftFor(font);
    setSaving(font.id);
    setError(null);
    try {
      const updated = await frameflowApi.updateFont(font.id, {
        display_name: draft.displayName,
        license_name: draft.licenseName,
        size_adjust: draft.sizeAdjust,
        baseline_shift: draft.baselineShift,
        tags: draft.tags.split(",").map((value) => value.trim()).filter(Boolean),
      });
      setDrafts((current) => { const next = { ...current }; delete next[font.id]; next[updated.id] = draftFor(updated); return next; });
      load();
      setSaved(font.id);
      window.setTimeout(() => setSaved((current) => current === font.id ? null : current), 1800);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Font profile save failed");
    } finally {
      setSaving(null);
    }
  }, [drafts, load]);

  const toggleLifecycle = useCallback(async (font: RegisteredFont) => {
    setSaving(font.id);
    setError(null);
    try {
      await frameflowApi.updateFont(font.id, { lifecycle: font.lifecycle === "ACTIVE" ? "RETIRED" : "ACTIVE" });
      load();
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Font lifecycle update failed");
    } finally {
      setSaving(null);
    }
  }, [load]);

  const activeCount = facets.data?.active;
  const tags = facets.data?.tags ?? [];
  const total = listing.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / 12));
  const currentPage = listing.data ? listing.data.offset / 12 : page;
  const visibleFonts = fonts;
  const displayedError = error || listing.error || facets.error;

  return <div className="view-page fonts-page">
    <PageHeader
      title="Caption Fonts"
      description="Google Fonts와 눈누에서 글꼴을 추가하거나 TTF/OTF 파일을 업로드해 자막에 사용하세요."
      actions={<>
        <Button type="button" variant="secondary" aria-expanded={showCatalog} onClick={() => setShowCatalog((value) => !value)}><Type size={14} />{showCatalog ? "폰트 카탈로그 닫기" : "폰트 더 찾기"}</Button>
        <input ref={fileInputRef} type="file" accept=".ttf,.otf,font/ttf,font/otf" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void register(file); }} />
        <Button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploading}><Upload size={14} />{uploading ? "Registering…" : "Register font"}</Button>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}><RefreshCw className={loading ? "spin" : undefined} size={14} /> Refresh</Button>
      </>}
    />

    {showCatalog && <FontCatalogBrowser fonts={fonts} onImported={load} />}

    <Card className="font-registry-callout">
      <span><Type size={19} /></span>
      <div><strong>등록된 자막 폰트</strong><p>Caption Designer에서 글꼴을 선택해 사용하세요. 미리보기와 영상 렌더링에 같은 폰트가 적용됩니다.</p></div>
      <Badge variant="success">{activeCount === undefined ? "불러오는 중…" : `${activeCount.toLocaleString()} active`}</Badge>
    </Card>

    <div className="font-registry-search">
      <Input aria-label="등록 폰트 이름과 태그 검색" maxLength={160} placeholder="이름 또는 태그 검색 · 예: 한글 손글씨, 고딕 700" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
      <select aria-label="폰트 태그 필터" value={tag} onChange={(event) => { setTag(event.target.value); setPage(0); }}><option value="">모든 태그</option>{tags.map((value) => <option key={value} value={value}>{value}</option>)}</select>
      <span>{listing.data ? `${total ? (listing.data.offset + 1).toLocaleString() : 0}–${(listing.data.offset + fonts.length).toLocaleString()} / ${total.toLocaleString()}개 스타일` : "목록 불러오는 중…"}</span>
    </div>

    <FontLanguageFilter facets={facets.data} catalog={languageCatalog} error={languageError} value={language} includePartial={includePartial} onChange={(value) => { setLanguage(value); setPage(0); }} onPartialChange={(value) => { setIncludePartial(value); setPage(0); }} />

    {displayedError && <Card className="font-registry-error" role="alert"><CircleAlert size={17} /><span>{displayedError}</span></Card>}
    {!displayedError && loading && <p className="experiment-history-state">Loading caption fonts…</p>}
    {!loading && facets.data?.total === 0 && <Card className="font-registry-empty"><Type size={25} /><h3>No fonts registered</h3><p>TTF 또는 OTF Face를 등록하면 Caption Designer의 글꼴 목록에 바로 표시됩니다.</p><Button type="button" onClick={() => fileInputRef.current?.click()}><Upload size={14} /> Register first font</Button></Card>}

    <div className="font-card-grid">
      {visibleFonts.map((font) => {
        const draft = drafts[font.id] ?? draftFor(font);
        const previewFont = { ...font, size_adjust: draft.sizeAdjust, baseline_shift: draft.baselineShift };
        return <Card className={`font-card ${font.lifecycle.toLowerCase()}`} key={font.id}>
          <header><span className="font-card-icon"><Type size={18} /></span><div><strong>{draft.displayName}</strong><small>{font.family_name} · {font.subfamily_name}</small></div><Badge variant={font.lifecycle === "ACTIVE" ? "success" : "warning"}>{font.lifecycle}</Badge></header>
          <RegisteredFontPreview font={previewFont} sample={languageCatalog?.languages.find((item) => item.code === language)?.sample ?? "가나다라마바사 Aa 0123"} />
          <p className="font-language-summary" title={fontLanguageDescription(font, language, languageCatalog)}>{fontLanguageDescription(font, language, languageCatalog)}</p>
          <div className="font-profile-fields">
            <label className="font-tags-field"><span>특징 태그 · 쉼표로 구분</span><Input aria-label={`${font.display_name} 태그`} value={draft.tags} onChange={(event) => setDrafts((current) => ({ ...current, [font.id]: { ...draft, tags: event.target.value } }))} /><div className="font-tags">{(font.tags ?? []).map((value) => <button type="button" key={value} onClick={() => { setTag(value); setPage(0); }}>{value}</button>)}</div></label>
            <label><span>Display name</span><Input value={draft.displayName} onChange={(event) => setDrafts((current) => ({ ...current, [font.id]: { ...draft, displayName: event.target.value } }))} /></label>
            <label><span>License</span><Input value={draft.licenseName} onChange={(event) => setDrafts((current) => ({ ...current, [font.id]: { ...draft, licenseName: event.target.value } }))} /></label>
            <label className="font-adjust-field"><span><SlidersHorizontal size={12} /> Visual size <b>{draft.sizeAdjust.toFixed(3)}</b></span><input type="range" min="0.5" max="2" step="0.005" value={draft.sizeAdjust} onChange={(event) => setDrafts((current) => ({ ...current, [font.id]: { ...draft, sizeAdjust: Number(event.target.value) } }))} /></label>
          </div>
          <dl><div><dt>Weight</dt><dd>{font.weight}</dd></div><div><dt>File</dt><dd>{formatBytes(font.size_bytes)}</dd></div><div><dt>Fingerprint</dt><dd><code title={font.sha256}>{font.sha256.slice(0, 12)}</code></dd></div></dl>
          <footer>
            <Button type="button" variant="ghost" size="sm" onClick={() => void toggleLifecycle(font)} disabled={saving === font.id}>{font.lifecycle === "ACTIVE" ? <Archive size={13} /> : <ArchiveRestore size={13} />}{font.lifecycle === "ACTIVE" ? "Retire" : "Restore"}</Button>
            <Button type="button" size="sm" onClick={() => void save(font)} disabled={saving === font.id}><Save size={13} />{saving === font.id ? "Saving…" : saved === font.id ? <><Check size={13} /> Saved</> : "Save profile"}</Button>
          </footer>
        </Card>;
      })}
    </div>
    {!loading && !displayedError && total === 0 && (facets.data?.total ?? 0) > 0 && <p className="google-font-state">검색 조건에 맞는 등록 폰트가 없습니다.</p>}
    <div className="google-font-pagination"><span>{loading ? "불러오는 중…" : `${currentPage + 1} / ${pageCount} 페이지`}</span><div><Button variant="secondary" disabled={loading || currentPage === 0} onClick={() => setPage(currentPage - 1)}>이전</Button><Button variant="secondary" disabled={loading || !listing.data?.has_more} onClick={() => setPage(currentPage + 1)}>다음</Button></div></div>
  </div>;
}
