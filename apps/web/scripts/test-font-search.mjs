import assert from "node:assert/strict";
import { matchesFontSearch, matchesFontLanguage, fontLanguageDescription } from "../src/lib/fonts.ts";

const serif = { display_name: "Playfair Display 700", family_name: "Playfair Display", subfamily_name: "Bold", weight: 700, tags: ["명조", "라틴", "굵은 글씨"], catalog_sources: [] };
const handwriting = { display_name: "Example 400", family_name: "Example", subfamily_name: "Regular", weight: 400, tags: ["손글씨", "한글", "귀여운"], catalog_sources: [{ source: "noonnu", name: "예시 글꼴", id: 123, variant: "400" }] };
assert.equal(matchesFontSearch(serif, "Playfair Display"), true, "English category aliases must not hide a literal family name");
assert.equal(matchesFontSearch(serif, "serif bold"), true);
assert.equal(matchesFontSearch(serif, "한글"), false);
assert.equal(matchesFontSearch(serif, "영문 바탕"), true);
assert.equal(matchesFontSearch(handwriting, "#한글 손글씨"), true);
assert.equal(matchesFontSearch(handwriting, "예시 글꼴"), true, "The other catalog's name remains searchable after file deduplication");
assert.equal(matchesFontSearch(handwriting, "한글 700"), false);
assert.equal(matchesFontSearch(handwriting, ""), true);
console.log("Font search checks passed");

const catalog = { revision: "coverage-1", source: "fixture", languages: [{ code: "ko", label: "한국어", sample: "가나다", required_count: 100 }] };
const taggedOnly = { ...handwriting, sha256: "abc", tags: ["한국어", "한글"] };
assert.equal(matchesFontLanguage(taggedOnly, "ko", catalog), false, "Editable tags cannot claim render coverage");
const partial = { ...taggedOnly, language_support: { revision: catalog.revision, sha256: "abc", status: "ready", supported: [], covered: { ko: 99 } } };
assert.equal(matchesFontLanguage(partial, "ko", catalog), false);
assert.equal(matchesFontLanguage(partial, "ko", catalog, true), true);
assert.equal(matchesFontLanguage({ ...partial, sha256: "different-file" }, "ko", catalog, true), false);
assert.equal(matchesFontLanguage({ ...partial, language_support: { ...partial.language_support, revision: "old" } }, "ko", catalog, true), false);
assert.equal(matchesFontLanguage({ ...partial, language_support: { ...partial.language_support, covered: { ko: 1 } } }, "ko", catalog, true), false);
assert.match(fontLanguageDescription(partial, "ko", catalog), /일부 지원.*99.*100/);
assert.equal(matchesFontLanguage({ ...partial, language_support: { ...partial.language_support, supported: ["ko"], covered: { ko: 100 } } }, "ko", catalog), true);
console.log("Font language filter checks passed");
