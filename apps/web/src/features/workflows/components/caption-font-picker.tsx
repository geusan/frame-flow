"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, LoaderCircle } from "lucide-react";
import { FontCatalogBrowser } from "@/components/views/font-catalog-browser";
import { FontLanguageFilter, useFontLanguageCatalog } from "@/components/shared/font-language-filter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import type { RegisteredFont } from "@/lib/api";
import { loadRegisteredFont, fontLanguageDescription } from "@/lib/fonts";

import { usePagedFonts, useFontFacets } from "@/lib/use-paged-fonts";

export function CaptionFontPicker({ fonts, selectedFontId, onImported, onApply }: {
  fonts: RegisteredFont[];
  selectedFontId: string;
  onImported: (font: RegisteredFont) => void;
  onApply: (font: RegisteredFont | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [language, setLanguage] = useState("");
  const [includePartial, setIncludePartial] = useState(false);
  const { catalog: languageCatalog, error: languageError } = useFontLanguageCatalog();
  const [page, setPage] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selectionSession = useRef(0);
  const selected = fonts.find((font) => font.id === selectedFontId);
  const listing = usePagedFonts({ q: query, language, include_partial: includePartial, offset: page * 36, limit: 36 }, open);
  const facets = useFontFacets(false, open);
  const total = listing.data?.total ?? 0;
  const currentPage = listing.data ? listing.data.offset / 36 : page;
  const visible = listing.data?.items ?? [];

  useEffect(() => () => { selectionSession.current += 1; }, []);

  function changeOpen(next: boolean) {
    selectionSession.current += 1;
    setOpen(next);
    if (next) { listing.reload(); facets.reload(); }
    setPending(null);
    setError(null);
  }

  function apply(font: RegisteredFont | null) {
    onApply(font);
    changeOpen(false);
  }

  async function chooseRegistered(font: RegisteredFont) {
    const session = selectionSession.current;
    setPending(font.id);
    setError(null);
    try {
      await loadRegisteredFont(font);
      if (session === selectionSession.current) { onImported(font); apply(font); }
    } catch (cause) {
      if (session === selectionSession.current) setError(cause instanceof Error ? cause.message : "폰트를 불러오지 못했습니다.");
    } finally {
      if (session === selectionSession.current) setPending(null);
    }
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild><Button type="button" variant="secondary" className="caption-font-picker-trigger" aria-label="Font family"><span>{selected?.display_name ?? (selectedFontId ? "등록 폰트" : "기본 글꼴")}</span><ChevronDown size={13} /></Button></DialogTrigger>
    <DialogContent className="caption-font-picker" overlayClassName="caption-font-picker-overlay" showCloseButton>
      <DialogHeader>
        <DialogTitle>자막 글꼴 선택</DialogTitle>
        <DialogDescription>텍스트를 선택한 뒤 글꼴을 적용하세요. 커서만 있으면 이후 입력할 텍스트에 적용됩니다.</DialogDescription>
      </DialogHeader>
      <section className="caption-font-picker-registered" aria-label="등록된 글꼴">
        <h3>등록된 글꼴 <span>{facets.data?.total.toLocaleString() ?? "—"}</span></h3>
        <Input className="caption-font-search" aria-label="글꼴 이름 또는 태그 검색" maxLength={160} placeholder="이름 또는 태그 검색 · 한글 손글씨, 고딕 700" value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} />
        <FontLanguageFilter facets={facets.data} catalog={languageCatalog} error={languageError} value={language} includePartial={includePartial} onChange={(value) => { setLanguage(value); setPage(0); }} onPartialChange={(value) => { setIncludePartial(value); setPage(0); }} />
        <div>
          <Button type="button" size="sm" variant={!selectedFontId ? "default" : "secondary"} disabled={pending !== null} onClick={() => apply(null)}>기본 글꼴</Button>
          {visible.map((font) => <Button key={font.id} type="button" size="sm" title={fontLanguageDescription(font, language, languageCatalog)} variant={font.id === selectedFontId ? "default" : "secondary"} disabled={pending !== null} onClick={() => void chooseRegistered(font)}>{pending === font.id && <LoaderCircle size={13} className="spin" />}{font.display_name}</Button>)}
        </div>
        <nav className="google-font-pagination" aria-label="등록 글꼴 페이지"><span>{listing.loading ? "불러오는 중…" : `${total ? currentPage * 36 + 1 : 0}–${currentPage * 36 + visible.length} / ${total.toLocaleString()}개 · ${currentPage + 1} / ${Math.max(1, Math.ceil(total / 36))}`}</span><div><Button size="sm" variant="secondary" disabled={listing.loading || currentPage === 0} onClick={() => setPage(currentPage - 1)}>이전</Button><Button size="sm" variant="secondary" disabled={listing.loading || !listing.data?.has_more} onClick={() => setPage(currentPage + 1)}>다음</Button></div></nav>
        {(error || listing.error || facets.error) && <p role="alert">{error || listing.error || facets.error}</p>}
        {!listing.loading && !listing.error && total === 0 && <p>검색 조건에 맞는 글꼴이 없습니다.</p>}
      </section>
      {open && <FontCatalogBrowser fonts={fonts} onImported={onImported} onApply={apply} />}
    </DialogContent>
  </Dialog>;
}
