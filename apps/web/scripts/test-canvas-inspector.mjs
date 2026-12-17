import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { migrateStoredGraph } from "../src/features/nodes/legacy-canvas-loader.ts";
import { latestNodeTemplates } from "../src/features/nodes/contracts.ts";
import { inputEdges, inputSlots, stepInputError, validateGraph, stepBusy } from "../src/lib/canvas-model.ts";
import { canApplyExperiment } from "../src/features/nodes/experiment-restore.ts";
import { executionError, runFailure } from "../src/features/nodes/execution-error.ts";
import { acceptsInput, characterCount, configError, displayNumber, displayValue, fieldError, formatDuration, inactiveReason, inputBindingLabel, inputThumbnail, isCanvasPromptField, numericValue, videoUsage } from "../src/features/nodes/inspector-values.ts";

const base = new URL("../../api/app/nodes/", import.meta.url);
const definitions = readdirSync(new URL("definitions/", base)).filter(name => name.endsWith(".json"))
  .flatMap(name => JSON.parse(readFileSync(new URL(`definitions/${name}`, base))));
const registry = JSON.parse(readFileSync(new URL("port_types.v1.json", base)));
const latest = latestNodeTemplates(definitions, registry);
const definitionFor = data => definitions.find(d => d.type_key === data.key && d.contract_version === data.contractVersion);
const make = (key, id, patch = {}) => ({ id, data: { ...latest.find(t => t.data.key === key).data, status: "SUCCEEDED", ...patch } });
for (const { data } of latest) {
  const def = definitionFor(data);
  for (const [key, value] of Object.entries(data.config)) {
    const schema = def.config_schema.properties[key];
    assert.equal(fieldError(schema, value, true), undefined, `${data.key}.${key}`);
    if (typeof value === "number") assert.equal(numericValue(displayNumber(key, value), schema), value);
  }
}
for (const [ms, text] of [[0, "0 ms"], [undefined, "미기록"], [999, "999 ms"], [1000, "1 s"], [12345, "12.35 s"], [59999, "1분"], [63120, "1분 3.12초"], [3599999, "1시간"], [3661000, "1시간 1분 1초"]]) {
  assert.equal(formatDuration(ms), text);
}
assert.equal(displayValue("face_limit", 20000), "20,000 면");
assert.equal(displayNumber("seed", 123456), "123456");
assert.equal(displayNumber("learning_rate", 0.00005), "0.00005");
const picture = { outputType: "Image", output: { kind: "image", url: "/current.png" }, outputArtifactIds: ["saved"] };
assert.deepEqual(inputThumbnail("Image", picture, "/api"), { kind: "image", url: "/current.png" });
assert.equal(inputThumbnail("Image", { ...picture, output: undefined }, "/api").url, "/api/artifacts/saved/content");
assert.equal(inputThumbnail("Image", { config: { artifact_type: "Image", artifact_id: "a/b" } }, "/api").url, "/api/artifacts/a%2Fb/content");
assert.equal(inputThumbnail("ImageList", { output: { kind: "image", images: [{ url: "/first.png" }] } }, "/api").url, "/first.png");
assert.equal(inputThumbnail("Image", undefined, "/api"), undefined);
assert.equal(inputThumbnail("Video", picture, "/api"), undefined);
const clip = { outputType: "Video", outputArtifactIds: ["clip"] };
assert.equal(inputThumbnail("Image", clip, "/api"), undefined);
assert.deepEqual(inputThumbnail("Video", clip, "/api"), { kind: "video", url: "/api/artifacts/clip/content" });
assert.deepEqual(inputThumbnail("MotionSourceVideo", { output: { kind: "video", url: "/a.mp4" } }, "/api"), { kind: "video", url: "/a.mp4" });
assert.deepEqual(inputThumbnail("Video", { output: { kind: "video", mimeType: "image/jpeg", url: "/a.jpg" } }, "/api"), { kind: "poster", url: "/a.jpg" });
assert.equal(inputThumbnail("Audio", clip, "/api"), undefined);
assert.equal(numericValue("20,000", { type: "integer" }), 20000);
assert.equal(numericValue("0", { type: "number", minimum: 0 }), 0);
assert.equal(numericValue("", { type: "number" }, true), undefined);
for (const value of ["", "0", "-1", "1,2", "1.2.3", "Infinity", "601"]) {
  assert.equal(typeof numericValue(value, { type: "number", exclusiveMinimum: 0, maximum: 600 }), "string");
}
assert.equal(typeof numericValue("1.2", { type: "integer" }), "string");
assert.equal(numericValue("1.005", { type: "number" }), 1.005);
const video = make("video.edit", "v");
const config = { ...video.data.config, target_duration_seconds: 75 };
const loaded = migrateStoredGraph({ nodes: [{ id: "v", data: { key: "video.edit", contractVersion: 1, config } }], edges: [] }, latest);
assert.equal(loaded.nodes[0].data.targetDurationSeconds, 75);
const length = definitionFor(video.data).config_schema.properties.target_duration_seconds;
assert.ok(acceptsInput(length, { type: "integer", default: 15 }));
assert.ok(!acceptsInput(length, { type: "integer", default: 181 }));
assert.ok(!acceptsInput(length, { type: "string", default: "15" }));
assert.ok(!acceptsInput(definitionFor(video.data).config_schema.properties.resolution, { type: "enum" }));
assert.equal(configError(definitionFor(video.data), config), undefined);
assert.ok(configError(definitionFor(video.data), { ...config, target_duration_seconds: 181 }));
assert.equal(videoUsage([4, 4, 4, 4, 4, 4], 15), 4);
assert.equal(videoUsage([4, undefined], 3), 1);
assert.equal(videoUsage([undefined, 1], 3), undefined);
assert.equal(videoUsage([undefined], 3), 1);
assert.ok(inactiveReason("pbr", { texture: false }, "tripo.3d.p1"));
assert.ok(inactiveReason("smart_low_poly", {}, "tripo.3d.p1"));
assert.equal(inactiveReason("smart_low_poly", {}, "tripo.3d.h3.1"), undefined);
assert.ok(inactiveReason("resolution", { output_count: 1 }, "google.image.fast"));
assert.equal(inactiveReason("resolution", config, "local.ffmpeg"), undefined);
assert.ok(inactiveReason("width", { resolution: "preview" }, ""));
assert.equal(inactiveReason("width", { resolution: "custom" }, ""), undefined);
const captions = make("video.reference_captions", "cap");
for (const [key, value] of Object.entries(captions.data.config)) {
  if (typeof value === "object") assert.ok(configError(definitionFor(captions.data), { ...captions.data.config, [key]: String(value) }));
}
const combine = make("prompt.combine", "join");
const fixed = make("prompt.input", "one", { configText: "fixed" });
const variable = make("prompt.input", "two", { configText: "variable" });
const promptDefinition = definitionFor(fixed.data);
assert.ok(isCanvasPromptField(promptDefinition, "text"));
assert.ok(!isCanvasPromptField(definitions.find(d => d.type_key === "generation.brief"), "text"));
assert.ok(!isCanvasPromptField(definitionFor(combine.data), "separator"));
const textField = promptDefinition.config_schema.properties.text;
assert.equal(characterCount("가🎬\n", textField.maxLength), "3 / 32,000자");
const script = { key: "script", type: "prompt", default: "첫 줄\n긴 대본".repeat(200) };
assert.ok(acceptsInput(textField, script));
assert.equal(inputBindingLabel("text", script, script.default), "실행 기본값이 본문과 같음 · script");
assert.equal(inputBindingLabel("text", script, ""), "실행 기본값이 본문과 다름 · script");
assert.equal(inputBindingLabel("text", { ...script, default: undefined }, ""), "실행 기본값 없음 · script");
assert.equal(inputBindingLabel("text", { key: "script", required: true }, "내용"), "실행 시 필수 · script");
assert.equal(inputBindingLabel("duration_seconds", { key: "length", default: 3 }), "실행 기본값 3 초 · length");
const nodes = [combine, fixed, variable];
const edge = (source, targetHandle) => ({ source, target: combine.id, targetHandle });
for (const handle of ["fixed", "input-fixed", "input-Prompt-0"]) {
  const first = edge("one", handle);
  const both = [first, edge("two", "variable")];
  assert.deepEqual(inputEdges(combine, both, 0), [first]);
  assert.match(stepInputError(combine, nodes, [first]), /variable/i);
  assert.match(validateGraph(nodes, [first]).join(" "), /variable/i);
  assert.equal(stepInputError(combine, nodes, both), null);
  assert.deepEqual(validateGraph(nodes, both), []);
}
assert.equal(inputSlots(make("audio.practice_track", "track")).filter(slot => slot.required).length, 2);
for (const status of ["QUEUED", "SUBMITTED", "CLAIMED", "RETRY_WAIT", "RUNNING"]) assert.ok(stepBusy(status));
const run = { status: "SUCCEEDED", node_id: "v", node_key: video.data.key, output: { kind: "video", title: "result", url: "/video" }, output_artifact_ids: ["file"] };
assert.ok(canApplyExperiment(video, run, definitionFor(video.data)));
for (const change of [{ status: "FAILED" }, { node_id: "other" }, { output: {} }, { output_artifact_ids: [] }, { output: { ...run.output, kind: "audio" } }]) {
  assert.equal(canApplyExperiment(video, { ...run, ...change }, definitionFor(video.data)), false);
}
const failedNode = { canvas_node_id: "target", node_key: "character.generate", status: "FAILED", error: "Studio character view 3/8 failed: Connection error." };
const failedRun = {
  status: "FAILED", graph: { nodes: [{ id: "target", data: { label: "Avatar reference set" } }] },
  node_runs: [{ status: "SUCCEEDED", error: "old" }, { status: "FAILED" }, failedNode],
};
assert.deepEqual(runFailure(failedRun), { nodeId: "target", label: "Avatar reference set", message: "이미지 3/8 · OpenAI 연결 오류" });
assert.equal(runFailure({ ...failedRun, status: "RUNNING" }).nodeId, "target");
assert.equal(runFailure({ ...failedRun, status: "CANCELED" }), undefined);
assert.equal(runFailure({ ...failedRun, status: "SUCCEEDED" }), undefined);
assert.equal(runFailure({ status: "RUNNING", node_runs: [{ ...failedNode, status: "RUNNING" }] }), undefined);
assert.match(runFailure({ status: "FAILED", node_runs: [] }).message, /기록되지/);
assert.equal(executionError("Studio character view 3/8 failed: OpenAI 연결 오류 (응답 수신 실패)"), "이미지 3/8 · OpenAI 연결 오류 (응답 수신 실패)");
assert.equal(executionError("Avatar view 2/8 failed: Request timed out."), "이미지 2/8 · 요청 시간 초과");
assert.equal(executionError("  ", ["Worker started", "Image import failed"]), "Image import failed");
assert.match(executionError(undefined, ["Worker started"]), /기록되지/);
assert.equal(executionError("비디오에 음성 트랙이 없습니다."), "비디오에 음성 트랙이 없습니다.");
assert.equal(executionError("Error code: 401 - {'error': {'message': 'secret'}}"), "인증 실패 (HTTP 401)");
assert.equal(executionError("Error code: 400 - {'error': {'message': 'Invalid image size'}}"), "Invalid image size (HTTP 400)");
assert.doesNotMatch(executionError("Failed https://example.invalid?key=secret token=secret Bearer secret\nsecret"), /secret/);
assert.doesNotMatch(executionError('{"request":"secret"}'), /secret/);
console.log(`Inspector checks passed across ${latest.length} current definitions.`);
