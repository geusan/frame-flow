import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { register } from "node:module";
import { linkId, parseBookmarks, uploadError } from "../src/features/youtube/model.ts";
import { canvasVideoId, videoFolders } from "../src/components/assets/video-folders.ts";

const loader = `
export function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) specifier = new URL(specifier.slice(2), "${new URL("../src/", import.meta.url)}").href;
  if ((specifier.startsWith("file:") || specifier.startsWith(".")) && !specifier.endsWith(".ts")) specifier += ".ts";
  return next(specifier, context);
}`;
register("data:text/javascript," + encodeURIComponent(loader));
const { results, channelPage, accountStatus } = await import("../src/features/youtube/api.ts");
const { catalog, videoCreation, videoDraft } = await import("../src/features/youtube/generation.ts");
const id = "sample98765";
for (const url of [`https://youtu.be/${id}?t=1`, `https://www.youtube.com/watch?v=${id}&list=abc`, `https://m.youtube.com/shorts/${id}`]) {
  assert.equal(linkId(url), id);
}
for (const invalid of ["search", "https://youtube.com/watch?v=bad", `https://youtube.com.evil.test/watch?v=${id}`, `javascript://youtu.be/${id}`]) {
  assert.equal(linkId(invalid), undefined);
}
assert.deepEqual(parseBookmarks(JSON.stringify([false, id, id, "<script>"])), [id]);
assert.deepEqual(parseBookmarks("{"), []);
assert.throws(() => results({ items: [{ id: "../video" }], next: "" }));
assert.equal(results({ items: [{ id, title: "test", channel: "channel", published: "" }], next: "ok" }).next, "ok");
assert.ok(uploadError({ title: "  ", description: "" }));
assert.ok(uploadError({ title: "영상", description: "꿈".repeat(1667) }));
assert.ok(uploadError({ title: "제목", description: "<>" }));
assert.equal(uploadError({ title: "제목", description: "꿈".repeat(1666) }), undefined);

const owned = {
  id, title: "내 영상", description: "설명", published: "2026-12-01", scheduled: "",
  revision: "a".repeat(64), thumbnail: "", privacy: "private", views: "10", likes: "0", comments: null,
};
const page = {
  id: "mine", title: "작업 채널", handle: "@studio", avatar: "", subscribers: null, public_videos: "0", views: "20",
  items: [owned], previous: "", next: "more",
};
assert.deepEqual(channelPage(page, "mine"), page);
assert.throws(() => channelPage(page, "another"));
for (const change of [{ privacy: "unknown" }, { id: "../sample" }, { views: "-1" }, { revision: "" }]) {
  assert.throws(() => channelPage({ ...page, items: [{ ...owned, ...change }] }, "mine"));
}
const { youtubeApi } = await import("../src/features/youtube/api.ts");
const preview = {
  status: "SUCCEEDED", outputType: "Video", output: { kind: "video", url: "/artifacts/proxy/content" },
  outputArtifactIds: ["original"],
};
assert.equal(canvasVideoId(preview), "original");
for (const patch of [{ status: "STALE" }, { status: "RUNNING" }, { status: "FAILED" }, { outputType: "MotionSourceVideo" },
  { output: { kind: "image" } }, { outputArtifactIds: [] }]) {
  assert.equal(canvasVideoId({ ...preview, ...patch }), undefined);
}
const project = { id: "project", name: "프로젝트" };
const chosen = { id: "final", name: "완성본" };
const updates = [];
const folders = videoFolders({
  async assetCollections() { return [{ ...project, filters: null }, { id: "auto", name: "저장된 필터", filters: {} }]; },
  async assetLibraryDetail(id) { return { asset: { type: "Video", id, collections: [project] } }; },
  async createAssetCollection(name) { assert.equal(name, chosen.name); return chosen; },
  async updateAssetLibrary(ids, changes) {
    updates.push({ ids, changes });
    return { items: [{ id: "original", type: "FinalVideo", collections: changes.add_collection_id ? [project, chosen] : [project] }] };
  },
});
assert.deepEqual(await folders.list(), [project]);
assert.deepEqual(await folders.current("original"), [project]);
await assert.rejects(folders.create(" ", []));
await assert.rejects(folders.create(" 프로젝트 ", [project]));
assert.deepEqual(await folders.create(" 완성본 ", [project]), chosen);
assert.deepEqual(await folders.change(canvasVideoId(preview), chosen.id, "add"), [project, chosen]);
assert.deepEqual(await folders.change("original", chosen.id, "remove"), [project]);
assert.deepEqual(updates, [
  { ids: ["original"], changes: { add_collection_id: "final" } },
  { ids: ["original"], changes: { remove_collection_id: "final" } },
]);
await assert.rejects(folders.change("other", chosen.id, "add"), /선택한 영상/);
console.log("Canvas video folders target the selected original and preserve other memberships.");
const channels = ["first", "second"].map(id => ({ id, title: "같은 채널명", handle: "@" + id, avatar: "" }));
const accounts = {
  channels, channel: channels[1], can_edit: true, configured: true, web_origin: "http://localhost:3000",
  redirect_uri: "http://localhost:8000/youtube/callback",
};
assert.equal(accountStatus(accounts).channel.handle, "@second");
assert.throws(() => accountStatus({ ...accounts, channel: { id: "other" } }));
assert.throws(() => accountStatus({ ...accounts, channels: [channels[1], channels[1]] }));
assert.equal(accountStatus({ ...accounts, channels: [], channel: null }).channel, null);
const previousFetch = globalThis.fetch;
try {
  globalThis.fetch = async (url, options) => {
    assert.equal(options.credentials, "include");
    const target = new URL(url);
    assert.equal(target.searchParams.get("channel_id"), "second");
    if (options.method === "DELETE") {
      assert.equal(target.pathname, "/youtube/connection");
      return Response.json({ revoked: true });
    }
    assert.equal(options.method, "POST");
    assert.equal(target.pathname, "/youtube/connection/select");
    return Response.json(accounts);
  };
  assert.equal((await youtubeApi.selectChannel("second")).channel.handle, "@second");
  assert.equal(await youtubeApi.disconnect("second"), true);
  globalThis.fetch = async (url, options) => {
    assert.ok(url.endsWith("/youtube/videos/" + id));
    assert.equal(options.method, "PUT");
    assert.equal(options.credentials, "include");
    assert.deepEqual(JSON.parse(options.body), {
      channel_id: "mine", title: "다시 봄", description: "", privacy: "unlisted", revision: owned.revision,
    });
    return Response.json({ ...owned, title: "다시 봄", privacy: "unlisted" });
  };
  const result = await youtubeApi.edit("mine", owned, { title: "다시 봄", description: "", privacy: "unlisted" });
  assert.equal(result.title, "다시 봄");
  assert.equal(result.privacy, "unlisted");
} finally {
  globalThis.fetch = previousFetch;
}

const root = new URL("../../api/app/nodes/", import.meta.url);
const defs = readdirSync(new URL("definitions/", root)).filter(name => name.endsWith(".json"))
  .flatMap(name => JSON.parse(readFileSync(new URL(`definitions/${name}`, root))))
  .map(def => ({ ...def, definition_digest: "digest-" + def.type_key }));
const ports = JSON.parse(readFileSync(new URL("port_types.v1.json", root)));
const models = [
  { logical_alias: "google.video.fast", enabled: true, configured: true, modality: "video" },
  { logical_alias: "google.video.disabled", enabled: false, configured: true, modality: "video" },
  { logical_alias: "google.image.fast", enabled: true, configured: true, modality: "image" },
];
const options = catalog(defs, ports, models);
assert.deepEqual(options.options.map(m => m.value), ["google.video.fast"]);
const input = { text: "  서울의 봄  ", model: "google.video.fast", aspect: "16:9", duration: 8, resolution: "720p" };
const { graph } = videoDraft(options, input);
assert.deepEqual(graph.nodes.map(n => [n.type_key, n.contract_version]), [["prompt.input", 1], ["video.generate", 1]]);
assert.equal(graph.nodes[0].config.text, "서울의 봄");
assert.equal(graph.nodes[1].definition_digest, "digest-video.generate");
assert.equal(graph.nodes[1].execution.model_alias, input.model);
assert.deepEqual(graph.nodes[1].config, { resolution: "720p", aspect_ratio: "16:9", duration_seconds: 8, output_count: 1 });
assert.equal(graph.edges[0].source_port, "prompt");
assert.equal(graph.edges[0].target_port, "prompt");
assert.throws(() => videoDraft(options, { ...input, duration: 7 }));
assert.throws(() => videoDraft(options, { ...input, model: "google.video.disabled" }));
assert.throws(() => videoDraft(options, { ...input, text: "  " }));
assert.throws(() => catalog(defs.filter(d => d.type_key !== "video.generate"), ports, models));

const calls = [];
const creator = videoCreation({
  async createCanvas(name, document) {
    assert.equal(document.graph.nodes.length, 2);
    calls.push(name);
    return { id: "canvas", revision: 9 };
  },
  async createCanvasRun(payload) {
    assert.deepEqual(payload, { canvas_id: "canvas", canvas_revision: 9, name: calls[0] });
    calls.push("run");
    return { id: "run" };
  },
});
await creator.start(options, input, id => calls.push(id));
assert.deepEqual(calls, ["YouTube · 서울의 봄", "canvas", "run"]);
console.log("YouTube channel, edits, links, bookmarks, metadata, registry-backed generation and run revision passed.");
