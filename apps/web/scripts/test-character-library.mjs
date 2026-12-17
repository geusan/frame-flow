import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { register } from "node:module";
import { characterGroups, characterLabels, coverView, identityName, lookName, supportingViews, usesCharacter } from "../src/components/characters/library-model.ts";

// Node's standalone TS runner needs the same alias and extension resolution as Next.
const loader = `
export function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) specifier = new URL(specifier.slice(2), "${new URL("../src/", import.meta.url)}").href;
  if ((specifier.startsWith("file:") || specifier.startsWith(".")) && !specifier.endsWith(".ts")) specifier += ".ts";
  return next(specifier, context);
}`;
register("data:text/javascript," + encodeURIComponent(loader));
const { characterDraft } = await import("../src/components/characters/canvas-draft.ts");
const { deserializeCanvasDocument } = await import("../src/features/nodes/canvas-document-adapter.ts");
const root = new URL("../../api/app/nodes/", import.meta.url);
const definitions = readdirSync(new URL("definitions/", root)).filter(name => name.endsWith(".json"))
  .flatMap(name => JSON.parse(readFileSync(new URL(`definitions/${name}`, root))))
  .map(def => ({...def, definition_digest: "digest-" + def.type_key}));
const ports = JSON.parse(readFileSync(new URL("port_types.v1.json", root)));

const images = ["baseline", "front", "profile", "smile"].map(role => ({ role, url: role, artifact_id: role }));
const base = { id: "a", name: "Studio Character 01", images, cover_url: "baseline", image_count: 4 };
const rosy = { ...base, id: "b", name: "Studio Character 01 · Rosy Makeup", library: { cover_id: "smile", pinned_ids: ["profile"] } };
assert.equal(identityName(rosy), base.name);
assert.equal(lookName(rosy), "Rosy Makeup");
assert.equal(coverView(base).role, "front");
assert.deepEqual(supportingViews(rosy).map(image => image.role), ["profile", "baseline"]);
assert.equal(characterGroups([base, rosy]).length, 2);
const grouped = { ...rosy, library: { ...rosy.library, parent_id: base.id, look_name: "장미" } };
assert.equal(lookName(grouped), "장미");
assert.deepEqual(characterGroups([grouped, base]), [[base, grouped]]);
assert.equal(characterLabels([grouped, base]).get("b"), "Studio Character 01 · 장미");
assert.equal(characterLabels([rosy, base]).get("b"), rosy.name);
assert.equal(usesCharacter({nodes:[{data:{config:{character_id: "a"}}}]}, base), true);
assert.equal(usesCharacter({nodes:[{data:{outputArtifactIds:["front"]}}]}, base), true);
assert.equal(usesCharacter({nodes:[{data:{config:{character_id:"other"}}}]}, base), false);
assert.throws(() => characterDraft(base, { kind: "lora" }, undefined, definitions, ports));
assert.throws(() => characterDraft(base, { kind: "character" }, undefined, definitions.filter(def => def.type_key !== "character.select"), ports));
const first = characterDraft(base, { kind: "character" }, undefined, definitions, ports);
assert.equal(first.graph.nodes.length, 1);
const source = first.graph.nodes[0];
assert.equal(source.type_key, "character.select");
assert.equal(source.definition_digest, "digest-character.select");
assert.deepEqual(source.config, { character_id: "a" });
assert.deepEqual(first.runtime.nodes[source.id].outputArtifactIds, ["a"]);
const original = structuredClone(first);
const trained = { ...rosy, lora:{ status: "READY" } };
const canvas = { document: first, ...deserializeCanvasDocument(first, definitions, ports) };
const result = characterDraft(trained, { kind: "lora" }, canvas, definitions, ports);
assert.deepEqual(first, original);
assert.deepEqual(result.graph.nodes[0], source);
assert.equal(result.graph.nodes[1].config.character_id, "b");
assert.equal(result.runtime.nodes[result.graph.nodes[1].id].output.url, "smile");
assert.equal(result.graph.nodes[3].type_key, "lora.image.generate");
assert.deepEqual(result.graph.edges.map(edge => edge.target_port), ["character","prompt"]);
assert.deepEqual(result.graph.edges.map(edge => edge.target), [result.graph.nodes[3].id,result.graph.nodes[3].id]);
assert.equal(new Set(result.graph.nodes.map(node => node.id)).size, 4);
assert.equal(deserializeCanvasDocument(result, definitions, ports).nodes[1].data.configText, "b");
const legacy = { nodes:[{ id:"unknown",position:{x:0,y:40},data:{key:"future.operation",config:{detail:"kept"}} }],edges:[] };
const migrated = characterDraft(base, { kind: "character" }, legacy, definitions, ports);
assert.deepEqual(migrated.graph.nodes[0].config, {detail:"kept"});
assert.equal(migrated.graph.nodes[0].unknown, true);
console.log("Character presentation, explicit grouping, usage, Registry source, LoRA wiring and draft preservation passed.");

const { characterPrompts, profileChanges } = await import("../src/components/characters/profile-prompts.ts");
const { profile, invalid } = profileChanges({
  height_cm: "169,5", shoulder_cm: "36", weight_kg: "", chest_cm: "87.5", waist_cm: " 64 ", hip_cm: "92",
  build: "긴 팔다리", face: " 둥근 턱선 ", skin: "코 주변 주근깨", features: "왼쪽 볼에 점",
  generation_notes: "자연광 연출", review_notes: "볼의 점 확인",
});
assert.deepEqual(invalid, []);
assert.equal(profile.height_cm, 169.5);
assert.equal(profile.weight_kg, null);
assert.deepEqual(profileChanges({ shoulder_cm: "-2", height_cm: "0", weight_kg: "20000", waist_cm: "six" }).invalid,
  ["키", "체중", "어깨너비", "허리둘레"]);
assert.equal(characterPrompts(base, rosy, {}).hasCriteria, false);
const look = { ...grouped, library: { ...grouped.library, look_description: "붉은 재킷" } };
const pair = characterPrompts(base, look, profile);
assert.equal(pair.hasCriteria, true);
for (const text of [pair.generation, pair.review]) {
  assert.ok(text.includes(pair.criteria));
  for (const expected of ["Studio Character 01 · 장미", "키 169.5 cm", "어깨너비 36 cm", "가슴둘레 87.5 cm", "허리둘레 64 cm",
    "엉덩이둘레 92 cm", "긴 팔다리", "둥근 턱선", "코 주변 주근깨", "왼쪽 볼에 점", "붉은 재킷"]) assert.ok(text.includes(expected), expected);
}
assert.ok(!pair.criteria.includes("체중"));
assert.ok(!characterPrompts(base, base, profile).criteria.includes("붉은 재킷"));
assert.match(pair.generation, /자연광 연출/);
assert.doesNotMatch(pair.generation, /볼의 점 확인/);
assert.match(pair.review, /볼의 점 확인/);
assert.doesNotMatch(pair.review, /자연광 연출/);
assert.match(pair.review, /판단 불가/);
assert.match(pair.review, /추정하거나 단정하지/);
const generation = {kind: "generation", text: pair.generation};
const both = characterDraft(look, { ...generation, review: pair.review }, undefined, definitions, ports);
assert.deepEqual(both.graph.nodes.map(n => n.type_key), ["asset.select","prompt.input","image.generate","image.describe"]);
assert.deepEqual(both.graph.edges.map(e => e.target_port), ["images", "prompt", "image"]);
assert.equal(both.graph.nodes[0].config.artifact_id, "smile");
assert.equal(both.graph.nodes[1].config.text, pair.generation);
assert.equal(both.graph.nodes[3].config.instructions, pair.review);
assert.equal(both.graph.edges[2].source, both.graph.nodes[2].id);
assert.equal(characterDraft(look, generation, undefined, definitions, ports).graph.nodes.length, 3);
assert.equal(characterDraft({...base, images: []}, generation, undefined, definitions, ports).graph.nodes.length, 2);
const check = {kind:"review",text:pair.review,image:{...images[0],artifact_id:"selected-result"}};
const reviewDoc = characterDraft(look, check, canvas, definitions, ports);
assert.deepEqual(first, original);
assert.deepEqual(reviewDoc.graph.nodes.slice(1).map(n => n.type_key), ["asset.select","image.describe"]);
assert.equal(reviewDoc.graph.nodes[1].config.artifact_id, "selected-result");
assert.equal(reviewDoc.graph.nodes[2].config.instructions, pair.review);
assert.equal(reviewDoc.graph.edges[0].target_port, "image");
assert.equal(deserializeCanvasDocument(reviewDoc, definitions, ports).nodes[2].data.config.instructions, pair.review);
assert.equal(characterDraft(trained, {kind:"lora",text:pair.generation}, undefined, definitions, ports).graph.nodes[1].config.text, pair.generation);
console.log("Shared criteria, look isolation, prompt selection and linked image review passed.");

const { avatarAngles, creationOptions, creationDraft } = await import("../src/components/characters/canvas-draft.ts");
const models = ["google.image.fast", "openai.image.default", "google.image.off", "google.text.fast"].map((logical_alias, i) => ({
  logical_alias, exact_model_id: logical_alias, modality: i === 3 ? "text" : "image", enabled: i !== 2, configured: i !== 1,
}));
const { preferred, options } = creationOptions("avatar", definitions, models);
assert.deepEqual(options.map(item => item.value), ["google.image.fast", "openai.image.default"]);
assert.equal(options[1].configured, false);
assert.equal(creationOptions("avatar", definitions.filter(def => def.contract_version !== 3), models).preferred, undefined);
assert.equal(creationOptions("avatar", definitions, []).preferred, undefined);
const input = { mode: "avatar", name: "하린", photo: images[0], prompts: ["파란 재킷"], model: preferred, aspect: "4:5" };
const avatar = creationDraft(input, definitions, ports);
const graph = avatar.document.graph;
assert.equal(avatarAngles.length, 8);
assert.deepEqual(graph.nodes.map(n => n.type_key), ["asset.select","prompt.input","character.generate"]);
assert.equal(graph.nodes[0].config.artifact_id, images[0].artifact_id);
assert.equal(graph.nodes[1].config.text, input.prompts[0]);
assert.deepEqual(avatar.targets, [graph.nodes[2].id]);
assert.equal(graph.nodes[2].contract_version, 3);
assert.equal(graph.nodes[2].config.shot_count, 8);
assert.equal(graph.nodes[2].config.shot_style, "avatar");
assert.equal(graph.nodes[2].config.character_name, input.name);
assert.equal(graph.nodes[2].config.aspect_ratio, "4:5");
assert.deepEqual(graph.edges.map(e => [e.target, e.target_port]), [[avatar.targets[0], "images"], [avatar.targets[0], "prompt"]]);
const restored = deserializeCanvasDocument(avatar.document, definitions, ports);
assert.equal(restored.nodes[2].data.model, preferred.value);
assert.equal(restored.nodes[2].data.config.shot_style, "avatar");
const { referenceInputs, canConnectReference, validateGraph, stepInputError } = await import("../src/lib/canvas-model.ts");
const { serializeCanvasDocument } = await import("../src/features/nodes/canvas-document-adapter.ts");
const multi = creationDraft({ ...input, additionalPhotos: images.slice(1) }, definitions, ports);
const { nodes: multiNodes, edges: multiEdges } = deserializeCanvasDocument(multi.document, definitions, ports);
const target = multiNodes.find(n => n.id === multi.targets[0]);
const refs = multiNodes.slice(0, 4);
const promptNode = multiNodes[4];
const promptEdge = multiEdges.at(-1);
const firstFour = multiEdges.slice(0, 4);
assert.deepEqual(firstFour.map(e => e.targetHandle), Array(4).fill("images"));
assert.deepEqual(firstFour.map(e => e.source), refs.map(n => n.id));
assert.equal(new Set(multiNodes.map(n => JSON.stringify(n.position))).size, multiNodes.length);
for (let i = 0; i <= 4; i++) {
  const inputs = referenceInputs(target, multiNodes, [...firstFour.slice(0, i), promptEdge]);
  assert.equal(inputs.limit, 4);
  assert.deepEqual([...inputs.images], images.slice(0, i).map(image => image.artifact_id));
  assert.equal(new Set(inputs.rows.map(row => row.handle)).size, i);
  if (i < 4) assert.ok(canConnectReference(inputs, refs[i]));
  if (i) assert.ok(!canConnectReference(inputs, refs[0]));
}
const mixed = [firstFour[0], promptEdge,
  { ...firstFour[1], target: promptNode.id, targetHandle: "input-Image-1" },
  { ...firstFour[2], targetHandle: "input-images" }, { ...firstFour[3], targetHandle: "input-Image-1" }];
const full = referenceInputs(target, multiNodes, mixed);
assert.deepEqual([...full.images], images.map(image => image.artifact_id));
assert.deepEqual(full.rows.map(row => !!row.handle), [true, false, true, true]);
assert.equal(referenceInputs(promptNode, multiNodes, mixed).rows.length, 1);
assert.deepEqual(validateGraph(multiNodes, mixed), []);
const fifth = { ...refs[0], id: "fifth", data: { ...refs[0].data, outputArtifactIds: ["another"] } };
assert.ok(!canConnectReference(full, fifth));
const overflow = [...mixed, { ...firstFour[0], id: "extra", source: fifth.id }];
assert.match(stepInputError(target, [...multiNodes, fifth], overflow), /최대 4장/);
assert.match(validateGraph([...multiNodes, fifth], overflow).join(" "), /최대 4장/);
const afterRemoval = mixed.filter(edge => edge !== mixed[3]);
const reopened = deserializeCanvasDocument(serializeCanvasDocument(multiNodes, afterRemoval, definitions), definitions, ports);
assert.deepEqual(reopened.edges, afterRemoval);
assert.deepEqual([...referenceInputs(target, reopened.nodes, reopened.edges).images], ["baseline", "front", "smile"]);
assert.throws(() => creationDraft({ ...input, additionalPhotos: [images[0]] }, definitions, ports));
assert.throws(() => creationDraft({ ...input, additionalPhotos: [...images.slice(1), {artifact_id:"x"}] }, definitions, ports));
assert.throws(() => creationDraft({ ...input, mode: "scenes", additionalPhotos: [images[1]] }, definitions, ports));
console.log("Ordered multi-image drafts, prompt attachments, legacy edges, capacity and removal passed.");
const prompts = ["기차", "공원", "영화관", "바다"];
const scenes = creationDraft({ ...input, mode: "scenes", prompts }, definitions, ports);
assert.equal(scenes.targets.length, 4);
assert.equal(scenes.document.graph.nodes.length, 9);
for (const [i,id] of scenes.targets.entries()) {
  const { nodes, edges } = scenes.document.graph;
  const [reference, text] = edges.slice(i * 2, i * 2 + 2);
  assert.equal(reference.source, nodes[0].id);
  assert.equal(reference.target, text.source);
  assert.equal(text.target, id);
  assert.ok(nodes.find(n => n.id === text.source).config.text.includes(prompts[i]));
  assert.equal(nodes.find(n => n.id === id).config.output_count, 1);
}
for (const patch of [{ prompts: [] }, { prompts }, { mode:"scenes", prompts:[...prompts, "다섯째"] }, { prompts:["  "] },
  { name:"" }, { aspect:"2:1" }, { model:{...preferred,configured:false} }, { photo:{artifact_id:""} }]) {
  assert.throws(() => creationDraft({ ...input, ...patch }, definitions, ports));
}
console.log("Avatar contract, reference image, model eligibility, shared source and independent scene prompts passed.");

const imageCatalog = [
  ["google.image.nano-banana-3", "gemini-nano-banana-3", "Google"],
  ["google.image.nano-banana-2.1", "gemini-nano-banana-2.1", "Google"],
  ["google.image.fast", "gemini-3.1-flash-image", "Google"],
  ["openai.image.2.6-sunburst", "gpt-image-2.6-sunburst", "OpenAI"],
  ["openai.image.default", "gpt-image-2", "OpenAI"],
  ["openai.image.2", "gpt-image-2", "OpenAI"],
].map(([logical_alias, exact_model_id, provider]) => ({
  logical_alias, exact_model_id, provider, configured: true, modality: "image", enabled: true,
}));
for (const mode of ["avatar", "scenes"]) {
  const choices = creationOptions(mode, definitions, imageCatalog);
  assert.deepEqual(choices.providers.map(item => item.label), ["Google", "OpenAI"]);
  assert.equal(choices.preferred.value, "google.image.fast");
  assert.equal(choices.providers[1].first.value, "openai.image.2.6-sunburst");
  assert.deepEqual(choices.providers[1].models.map(item => item.label), ["gpt-image-2.6-sunburst", "gpt-image-2"]);
  assert.equal(choices.providers[0].models.length, 3);
  for (const model of choices.options) {
    const { document, targets } = creationDraft({ ...input, mode, model, prompts: mode === "scenes" ? prompts : input.prompts }, definitions, ports);
    for (const target of targets) {
      const node = document.graph.nodes.find(n => n.id === target);
      assert.equal(node.execution.model_alias, model.value);
      assert.equal(node.execution.provider, model.provider);
    }
  }
  const oauth = creationOptions(mode, definitions, imageCatalog.map(m => ({ ...m, configured: m.provider !== "OpenAI" })));
  assert.equal(oauth.providers[1].first.configured, false);
  assert.throws(() => creationDraft({ ...input, mode, model: oauth.providers[1].first }, definitions, ports));
}
console.log("Google and OpenAI selection, duplicate aliases and eligibility verified for avatar sets and free scenes.");
