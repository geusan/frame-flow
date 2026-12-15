import assert from "node:assert/strict";
import { loadRegisteredFont, retainFontPreview } from "../src/lib/fonts.ts";
import { captionFontIds } from "../src/features/workflows/rich-caption.ts";

const faces = new Set();
const waiting = [];
globalThis.document = { fonts: faces };
globalThis.FontFace = class {
  load() { return new Promise((resolve, reject) => waiting.push({ resolve: () => resolve(this), reject })); }
};
const font = (id) => ({ css_family: id, sha256: id, url: `/font/${id}`, style: "normal", weight: 400 });

const firstPage = retainFontPreview(font("page-one"));
waiting.shift().resolve();
await firstPage.ready;
assert.equal(faces.size, 1);
firstPage.release();
assert.equal(faces.size, 0, "Leaving a page releases its preview font");

const abandonedPage = retainFontPreview(font("slow-page"));
abandonedPage.release();
waiting.shift().resolve();
await abandonedPage.ready;
assert.equal(faces.size, 0, "A late download cannot attach an abandoned page's font");

const preview = retainFontPreview(font("editor-font"));
const selected = loadRegisteredFont(font("editor-font"));
assert.equal(waiting.length, 1, "A selected font reuses the visible preview's download");
waiting.shift().resolve();
await selected;
preview.release();
assert.equal(faces.size, 1, "Paging must not unload a font used by the caption editor");
console.log("Paged font preview lifecycle checks passed");

assert.deepEqual(captionFontIds({ default_style: { font_id: "default" }, content: { type: "doc", content: [
  { type: "paragraph", content: [{ type: "text", text: "아직 시간 표시가 없는 초안", marks: [{ type: "textStyle", attrs: { fontId: "pinned" } }] }] },
  { type: "paragraph", content: [{ type: "text", text: "다른 문구", marks: [{ type: "textStyle", attrs: { fontId: "pinned" } }] }] },
] } }), ["default", "pinned"], "Load only document references, including an unfinished caption and retired font IDs");
