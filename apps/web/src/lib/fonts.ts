import type { CSSProperties } from "react";
import type { RegisteredFont, FontLanguageCatalog } from "@/lib/api";

type FontFile = Pick<RegisteredFont, "css_family" | "sha256" | "url" | "style" | "weight">;
interface FontLoad { ready: Promise<FontFace>; face?: FontFace; previews: number; pinned: boolean }
const loadedFonts = new Map<string, FontLoad>();

export function matchesFontLanguage(font: RegisteredFont, language: string, catalog: FontLanguageCatalog | null, includePartial = false): boolean {
  if (!language) return true;
  const support = font.language_support;
  if (!catalog || !support || support.status !== "ready" || support.revision !== catalog.revision || support.sha256 !== font.sha256) return false;
  if (support.supported.includes(language)) return true;
  const required = catalog.languages.find((item) => item.code === language)?.required_count ?? 0;
  return includePartial && required > 0 && (support.covered[language] ?? 0) / required >= 0.5;
}

export function fontLanguageDescription(font: RegisteredFont, language: string, catalog: FontLanguageCatalog | null): string {
  const support = font.language_support;
  if (!catalog || !support || support.revision !== catalog.revision || support.sha256 !== font.sha256) return "언어 지원 분석 전";
  if (support.status !== "ready") return "문자표를 확인할 수 없습니다";
  const selected = catalog.languages.find((item) => item.code === language);
  if (selected) {
    const covered = support.covered[language] ?? 0;
    return `${selected.label} ${covered === selected.required_count ? "지원" : covered ? "일부 지원" : "미지원"} · ${covered.toLocaleString()} / ${selected.required_count.toLocaleString()}자`;
  }
  const labels = catalog.languages.filter((item) => support.supported.includes(item.code)).map((item) => item.label);
  return labels.length ? `기본 문자 지원: ${labels.join(" · ")}` : `검사한 ${catalog.languages.length}개 언어의 기본 문자를 모두 갖춘 언어 없음`;
}

export function matchesFontSearch(font: RegisteredFont, query: string): boolean {
  const aliases: Record<string, string> = { "영문": "라틴", "영어": "라틴", "바탕": "명조", "세리프": "명조", "산세리프": "고딕", "sans": "고딕", "sans-serif": "고딕", "serif": "명조", "monospace": "고정폭", "handwriting": "손글씨", "display": "장식체", "bold": "굵은 글씨", "italic": "이탤릭", "korean": "한글" };
  const haystack = [font.display_name, font.family_name, font.subfamily_name, String(font.weight), ...(font.tags ?? []), ...(font.catalog_sources ?? []).map((source) => source.name)].join(" ").toLocaleLowerCase();
  return query.toLocaleLowerCase().split(/[\s,#]+/).filter(Boolean).every((term) => haystack.includes(term) || (aliases[term] && haystack.includes(aliases[term])));
}

function fontLoad(font: FontFile): { key: string; entry: FontLoad } {
  const key = `${font.css_family}:${font.sha256}`;
  const current = loadedFonts.get(key);
  if (current) return { key, entry: current };
  const face = new FontFace(font.css_family, `url("${font.url}")`, { style: font.style, weight: String(font.weight), display: "swap" });
  const entry: FontLoad = { ready: Promise.resolve(face), previews: 0, pinned: false };
  entry.ready = face.load().then((loaded) => {
    entry.face = loaded;
    if (entry.pinned || entry.previews > 0) document.fonts.add(loaded);
    return loaded;
  }).catch((error: unknown) => {
    if (loadedFonts.get(key) === entry) loadedFonts.delete(key);
    throw error;
  });
  loadedFonts.set(key, entry);
  return { key, entry };
}

export function loadRegisteredFont(font: FontFile): Promise<FontFace> {
  const { entry } = fontLoad(font);
  entry.pinned = true;
  if (entry.face) document.fonts.add(entry.face);
  return entry.ready;
}

export function retainFontPreview(font: FontFile): { ready: Promise<FontFace>; release: () => void } {
  const { key, entry } = fontLoad(font);
  entry.previews += 1;
  let released = false;
  return { ready: entry.ready, release: () => {
    if (released) return;
    released = true;
    entry.previews -= 1;
    if (!entry.pinned && entry.previews === 0) {
      if (entry.face) document.fonts.delete(entry.face);
      if (loadedFonts.get(key) === entry) loadedFonts.delete(key);
    }
  } };
}

export function fontPreviewStyle(font: RegisteredFont): CSSProperties {
  return {
    fontFamily: `"${font.css_family}", "Noto Sans KR", sans-serif`,
    fontWeight: font.weight,
    fontStyle: font.style,
    fontSize: `${30 * font.size_adjust}px`,
  };
}
