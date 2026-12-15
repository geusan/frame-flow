"use client";

import { useEffect, useState } from "react";
import { frameflowApi, type FontLanguageCatalog, type FontFacets } from "@/lib/api";

let catalogRequest: Promise<FontLanguageCatalog> | null = null;

export function useFontLanguageCatalog() {
  const [catalog, setCatalog] = useState<FontLanguageCatalog | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    if (!catalogRequest) catalogRequest = frameflowApi.fontLanguages().catch((cause: unknown) => { catalogRequest = null; throw cause; });
    catalogRequest.then((value) => { if (active) setCatalog(value); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);
  return { catalog, error };
}

export function FontLanguageFilter({ facets, catalog, error, value, includePartial, onChange, onPartialChange }: {
  facets?: FontFacets;
  catalog: FontLanguageCatalog | null;
  error: boolean;
  value: string;
  includePartial: boolean;
  onChange: (value: string) => void;
  onPartialChange: (value: boolean) => void;
}) {
  const unverified = facets?.unverified ?? 0;
  const counts = includePartial ? facets?.partial_languages : facets?.languages;
  return <div className="font-language-filter">
    <label><span>렌더링 언어</span><select aria-label="렌더링 가능한 언어" value={value} disabled={!catalog} onChange={(event) => onChange(event.target.value)}>
      <option value="">{catalog ? "전체 언어" : error ? "언어 목록을 불러오지 못했습니다" : "언어 목록 불러오는 중…"}</option>
      {catalog?.languages.map((language) => <option key={language.code} value={language.code}>{language.label}{counts ? ` (${(counts[language.code] ?? 0).toLocaleString()})` : ""}</option>)}
    </select></label>
    <label className="font-language-partial"><input type="checkbox" checked={includePartial} onChange={(event) => onPartialChange(event.target.checked)} />일부 문자 지원 포함 (50% 이상)</label>
    <p>폰트 파일에 포함된 기본 문자 기준입니다. 드문 글자·복잡한 조합은 문구에 따라 다를 수 있습니다.{catalog && unverified > 0 && ` 미확인 ${unverified.toLocaleString()}개는 언어 필터에서 제외됩니다.`}</p>
  </div>;
}
