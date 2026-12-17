import assert from "node:assert/strict";
import {
  activeAt, analysisCues, groupCues, previewTimes, resultCounts, resultTitle, searchResult, sourceId,
} from "../src/features/references/analysis-model.ts";

const manifest = {
  source: { duration_ms: 12000 },
  speech: {
    text: "Make a coffee",
    segments: [{ index: 0, start_ms: 0, end_ms: 3400, text: "Make a coffee" }],
    language_code: "english",
  },
  visual: {
    shots: [{ index: 0, start_ms: 0, end_ms: 12000, transition_in: "cut", scene_score: 0.9 }],
    actions: [],
    text_tracks: [[0, "Daily recipe"], [4200, "Milk"], [4200, "우유"], [8300, "Ice"]].map(([start_ms, text]) => ({
      start_ms, end_ms: 12000, text, kind: "label", confidence: 0.97,
    })),
  },
  audio: { music_intervals: [], sound_effects: [] },
  provenance: { semantic_model: "sample-model" },
};
const result = {
  asset: { filename: "ReferenceAnalysis · art_abc" },
  detail: { metadata: { source_artifact_id: "original" }, input_artifact_ids: ["legacy"] },
  source: { metadata: { title: "Morning routine", creator: "Cafe", filename: "demo.mp4" } },
  manifest,
};
assert.deepEqual(resultCounts(manifest), ["1 shot", "0 actions", "4 texts", "0 SFX"]);
assert.equal(sourceId(result.detail), "original");
assert.equal(sourceId({ ...result.detail, metadata: {} }), "legacy");
assert.equal(resultTitle(result), "Morning routine");
assert.equal(resultTitle({ ...result, source: { metadata: { filename: "Coffee.mov" } } }), "Coffee");
assert.equal(resultTitle({ ...result, source: undefined }), "Daily recipe");
for (const q of ["morning", "cafe", "sample-model", "우유"]) assert.ok(searchResult(result, q).found);
assert.equal(searchResult(result, "MILK").matches[0].start, 4200);
assert.equal(searchResult(result, "COFFEE").matches[0].kind, "speech");
assert.equal(searchResult(result, "no-match").found, false);
assert.equal(searchResult(result, " ").matches.length, 0);
const groups = groupCues(analysisCues(manifest).filter(cue => cue.kind === "text"));
assert.deepEqual(groups.map(group => group.length), [1, 2, 1]);
assert.ok(activeAt(groups[0][0], 5000));
assert.ok(activeAt(groups[1][0], 4200));
assert.ok(!activeAt(groups[1][0], 12000));
assert.deepEqual(previewTimes(manifest), [300, 4500, 8600]);
const short = { ...manifest, source: { duration_ms: 1 }, visual: { shots: [], actions: [], text_tracks: [] } };
assert.deepEqual(previewTimes(short), [0, 0, 0]);
const cuts = [0, 3000, 6000, 9000].map(start_ms => ({ start_ms, end_ms: start_ms + 3000 }));
assert.deepEqual(previewTimes({ ...manifest, visual: { shots: cuts } }), [1500, 7500, 10500]);
console.log("Reference title, matching, overlapping cues and preview checks passed");
