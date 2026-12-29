import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { register } from "node:module";
import { characterGroups, characterLabels, coverView, identityName, lookName, supportingViews, usesCharacter } from "../src/components/characters/library-model.ts";

// Node's standalone TS runner needs the same alias and extension resolution as Next.
const loader = `
export function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) specifier = new URL(specifier.slice(2), "${new URL("../src/", import.meta.url)}").href;
  if ((specifier.startsWith("file:") || specifier.startsWith(".")) && !specifier.endsWith(".ts") && !specifier.endsWith(".js")) specifier += ".ts";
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
const replacementModels = [{ ...models[0], enabled: false }, { ...models[1], configured: true }];
const appended = characterDraft(look, generation, { document: both }, definitions, ports, replacementModels);
const generatedImages = appended.graph.nodes.filter(node => node.type_key === "image.generate");
assert.deepEqual(generatedImages.map(node => node.execution.model_alias), ["google.image.fast", "openai.image.default"]);
assert.equal(generatedImages[1].execution.provider, "openai");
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

const { editableProfile } = await import("../src/components/characters/profile-prompts.ts");
const { fitDimensions, sections } = await import("../src/features/mannequin/measurements.ts");
const { createMannequin } = await import("../src/features/mannequin/model.ts");
const sourceProfile = Object.freeze({
  height_cm: 163, weight_kg: 52, shoulder_cm: 36.5, chest_cm: 87, waist_cm: 67, hip_cm: 92,
  build: "밑가슴둘레 72cm",
});
const editable = editableProfile(sourceProfile);
assert.equal(editable.underbust_cm, 72);
assert.equal(editable.build, "");
assert.equal(editableProfile({build:"밑가슴둘레 76,5 cm"}).underbust_cm, 76.5);
assert.equal(editableProfile({build:"밑가슴둘레 72cm, 긴 팔"}).underbust_cm, undefined);
assert.deepEqual(profileChanges({waist_cm: "68"}, sourceProfile).profile, {waist_cm: 68});
assert.deepEqual(profileChanges({underbust_cm: ""}, sourceProfile).profile, {underbust_cm: null, build: ""});
assert.deepEqual(profileChanges({build: "긴 팔"}, sourceProfile).profile, {underbust_cm: 72, build: "긴 팔"});
const changed = profileChanges({underbust_cm: "73,5"}, sourceProfile).profile;
assert.deepEqual(changed, {underbust_cm:73.5, build:""});
const bodyPrompts = characterPrompts(base, base, { ...sourceProfile, ...changed });
for (const prompt of [bodyPrompts.generation, bodyPrompts.review]) {
  assert.equal(prompt.match(/밑가슴둘레/g).length, 1);
  assert.ok(prompt.includes("밑가슴둘레 73.5 cm"));
  assert.ok(!prompt.includes("72cm"));
}
for (const input of [{height_cm: 0}, {weight_kg: NaN}, {chest_cm: Infinity}, {waist_cm: 900}, {hip_cm: -1}]) {
  assert.ok(fitDimensions(input).invalid.length);
}
function assertManifold(geometry) {
  const edges = new Map();
  const indices = geometry.index.array;
  for (let t = 0; t < indices.length; t += 3) {
    for (let i = 0; i < 3; i++) {
      const a = indices[t + i], b = indices[t + (i + 1) % 3];
      assert.notEqual(a, b);
      const key = a < b ? a + "," + b : b + "," + a;
      const entry = edges.get(key) || { count:0, balance:0 };
      entry.count++;
      entry.balance += a < b ? 1 : -1;
      edges.set(key, entry);
    }
  }
  for (const [edge, {count, balance}] of edges) {
    assert.equal(count, 2, "open or duplicate edge " + edge);
    assert.equal(balance, 0, "inverted face " + edge);
  }
}
const precise = (a, b) => assert.ok(Math.abs(a - b) < .001, a + " vs " + b);
for (const input of [editable, {}, {height_cm: 184, shoulder_cm: 46, weight_kg: 83, chest_cm: 102.25, underbust_cm: 93.1, waist_cm: 89, hip_cm: 100}]) {
  const {dimensions, invalid} = fitDimensions(input);
  assert.deepEqual(invalid, []);
  const model = createMannequin(dimensions);
  const {body, measured} = model;
  assert.equal(body.userData.schema, "mannequin.v1");
  assert.ok(!("weight_kg" in measured));
  for (const [key, value] of Object.entries(measured)) precise(value, dimensions[key]);
  const vertices = body.getObjectByName("Body").geometry.attributes.position;
  for (const key of sections) {
    const loop = model.loops[key];
    // Check the serialized mesh plane independently of the fit formula.
    const ring = [];
    for (let i = 0; i < vertices.count; i++) {
      if (vertices.getY(i) === loop[0].y) ring.push([vertices.getX(i), vertices.getZ(i)]);
    }
    assert.equal(ring.length, loop.length);
    const length = ring.reduce((sum, [x, z], i) => {
      const [a, b] = ring[(i+1) % ring.length];
      return sum + Math.hypot(x-a, z-b);
    }, 0);
    precise(length * 100, dimensions[key]);
  }
  for (const mesh of body.children) {
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));
    if (input === editable) assertManifold(mesh.geometry);
  }
  model.dispose();
}
console.log("Mannequin profile compatibility, independent mesh measurements and closed surfaces passed.");

const { dragJoint, handles, jointPosition, normalizePose, poseRig, presets } = await import("../src/features/mannequin/pose.ts");
const mannequin = createMannequin(fitDimensions(editable).dimensions);
const positions = () => mannequin.body.children.map(mesh => mesh.geometry.attributes.position.array.slice());
const bind = positions();
const applyPose = poseRig(mannequin);
// Match the fitted body landmarks once, before posing. Check the actual
// deformed vertices instead of reusing precomputed standing measurements.
const xyz = mannequin.body.getObjectByName("Body").geometry.attributes.position;
const landmark = new Map(Array.from({length:xyz.count}, (_,i) => [[xyz.getX(i), xyz.getY(i), xyz.getZ(i)].join(), i]));
const indexes = points => points.map(p => landmark.get(p.toArray().join()));
const rings = sections.map(key => [key,indexes(mannequin.loops[key])]);
const [shoulderA, shoulderB] = indexes(mannequin.shoulders);
const distanceCm = (a,b) => Math.hypot(xyz.getX(a)-xyz.getX(b),xyz.getY(a)-xyz.getY(b),xyz.getZ(a)-xyz.getZ(b))*100;
for (const pose of [...Object.values(presets),{leftLeg:{thigh:83,apart:12},rightLeg:{thigh:-4,apart:29},torso:{turn:33,lean:18}}]) {
  applyPose(pose);
  precise(distanceCm(shoulderA,shoulderB),editable.shoulder_cm);
  for (const [key,ring] of rings) {
    const circumference=ring.reduce((sum,a,i)=>sum+distanceCm(a,ring[(i+1)%ring.length]),0);
    precise(circumference, editable[key]);
  }
  for (const mesh of mannequin.body.children) {
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));
  }
  if (pose !== presets["기본"]) assert.ok(positions().some((arr, i) => arr.some((v, j) => bind[i][j] !== v)));
}
// The selfie needs a perspective camera. Keep the near arm entering
// the lower left and the wrist (holding the phone) outside the frame.
const { PerspectiveCamera, Vector3 } = await import("three");
const { selfieFrame, selfieFov } = await import("../src/features/mannequin/viewport.ts");
const selfie = presets.셀카;
assert.deepEqual(normalizePose(selfie), selfie);
applyPose(selfie);
const selfieCamera = new PerspectiveCamera(selfieFov, 4 / 5, .005, 30);
const { perspective } = selfieFrame(mannequin.joints.scale);
selfieCamera.position.fromArray(perspective);
selfieCamera.lookAt(new Vector3().fromArray(perspective, 3));
selfieCamera.updateMatrixWorld();
const projectedJoint = name => jointPosition(mannequin.joints, selfie, handles.find(h => h[0] === name)).project(selfieCamera);
const nose = projectedJoint("head"), nearElbow = projectedJoint("rightElbow"), nearWrist = projectedJoint("rightWrist");
assert.ok(nose.x < -.15 && nose.x > -.5 && nose.y > .28 && nose.y < .55);
assert.ok(nearElbow.x < -.55 && nearElbow.x > -.9 && nearElbow.y < -.2 && nearElbow.y > -.65);
assert.ok(nearWrist.x < -1 && nearWrist.y < -1);
assert.ok(projectedJoint("leftWrist").x > 0);
const footBox = side => mannequin.body.getObjectByName("Foot." + side).geometry.boundingBox;
assert.ok(Math.abs(footBox("R").min.y - footBox("L").min.y) < .0001);
assert.ok(footBox("L").min.x > footBox("R").max.x);
console.log("Selfie crop, anatomical sides and foot contact passed.");
const { matchingPose, poseSettings, savedFrame, storePose } = await import("../src/features/mannequin/pose-storage.ts");
const copy = {
  pose: selfie, aspect: "4:5", preset: "셀카", scene: "셀카", dimensions: fitDimensions(editable).dimensions,
  framing: { perspective },
};
const settings = poseSettings(copy, "저장한 셀카");
const archive = { document: { ...settings, pose: selfie, dimensions: copy.dimensions } };
assert.deepEqual(savedFrame(settings), copy.framing);
assert.equal(matchingPose([archive], copy, settings, true), archive);
assert.equal(matchingPose([archive], copy, {...settings, scene:"밤"}, false), archive);
assert.equal(matchingPose([archive], copy, {...settings, scene:"밤"}, true), undefined);
assert.equal(matchingPose([archive], {...copy,pose:{}},settings,false), undefined);
assert.equal(matchingPose([archive], {...copy,dimensions:{...copy.dimensions, waist_cm:70}},settings,false), undefined);
assert.equal(matchingPose([archive], copy, {...settings,aspect:"1:1"},false), undefined);
assert.equal(matchingPose([archive], copy, {...settings,framing:perspective.map(n=>n+.02)},false), undefined);
assert.equal(matchingPose([archive], copy, {...settings,projection:"orthographic"},false), undefined);
assert.deepEqual(await storePose({saveCharacterPose: (...args)=>args}, "a", settings, {
  capture: async () => "png", poseFile: async () => "glb",
}), ["a",settings,"png","glb"]);
console.log("Pose archives restore cameras and reuse saved previews only for matching geometry.");
const reading = presets["독서"];
applyPose(reading);
const seated = positions();
applyPose(presets["걷기"]);
applyPose(reading);
assert.deepEqual(positions(), seated);
applyPose({});
assert.deepEqual(positions(), bind);
assert.deepEqual(normalizePose({leftArm:{elbow:999, hand:NaN, thigh:1}, unknown:1}), {leftArm:{elbow:145}});
const handleFor = name => handles.find(([id]) => id === name);
const joint = (name, pose = reading) => jointPosition(mannequin.joints, pose, handleFor(name));
const wrist = joint("leftWrist");
assert.ok(wrist.z > joint("leftElbow").z && wrist.y > joint("leftElbow").y);
assert.ok(joint("head").y < joint("head",{}).y);
assert.ok(joint("leftKnee").z > .3 && joint("leftKnee").y > joint("leftAnkle").y + .3);
const project = p => ({x:350 * (p.x - p.z), y:-500 * p.y});
const targetPoint = {x:project(wrist).x + 30, y:project(wrist).y - 24};
const dragged = dragJoint(mannequin.joints, reading, handleFor("leftWrist"), targetPoint, project);
const actualPoint = project(joint("leftWrist", dragged));
assert.ok(Math.hypot(actualPoint.x - targetPoint.x, actualPoint.y - targetPoint.y) < 1);
assert.deepEqual(dragged.rightArm, reading.rightArm);
assert.equal(reading.leftArm.elbow, 103);
mannequin.dispose();
console.log("Presets, anatomical limits, wrist drag and drift-free reset passed.");

const { poseCatalog, posePrompt, savePoseScene } = await import("../src/features/mannequin/pose-scene.ts");
const catalog = await poseCatalog({listNodeDefinitions: () => definitions, listNodePortTypes: () => ports, listModels: () => imageCatalog});
const poseInput = {name: base.name, criteria:pair.criteria, scene:"카페에서 책을 읽는 모습", photo:coverView(look),
  preview:{artifact_id:"pose",url:"render.png"}, model:catalog.preferred, aspect:"9:16"};
let poseDraftCount=0;
const poseApi = {
  async createCanvas(name, doc) {
    poseDraftCount++;
    assert.ok(name.includes(base.name));
    const {nodes,edges} = doc.graph;
    assert.deepEqual(nodes.map(n=>n.type_key), ["asset.select","asset.select","prompt.input","image.generate"]);
    assert.deepEqual(edges.map(e=>e.target_port), ["images","images","prompt"]);
    assert.deepEqual(edges.map(e=>e.source),nodes.slice(0,3).map(n=>n.id));
    assert.deepEqual(edges.map(e=>e.target),[nodes[2].id,nodes[2].id,nodes[3].id]);
    assert.deepEqual(nodes.slice(0,2).map(n=>n.config.artifact_id), ["pose","smile"]);
    for (const text of [pair.criteria,poseInput.scene,"1번 이미지","2번 이미지"]) assert.ok(nodes[2].config.text.includes(text));
    assert.equal(nodes[3].contract_version,1);
    assert.equal(nodes[3].execution.model_alias,catalog.preferred.value);
    assert.equal(nodes[3].config.output_count,1);
    assert.equal(nodes[3].config.aspect_ratio,poseInput.aspect);
    assert.ok(nodes[1].ui.position.y - nodes[0].ui.position.y > 714);
    const restored = deserializeCanvasDocument(doc,definitions,ports);
    assert.deepEqual(restored.edges.map(e=>e.source),edges.map(e=>e.source));
    assert.equal(restored.nodes[3].data.status,"READY");
    assert.equal(stepInputError(restored.nodes[3],restored.nodes,restored.edges),null);
    return {id:"new-draft",revision:3};
  },
};
const savedScene = await savePoseScene(poseApi,catalog,poseInput);
assert.ok(savedScene.target);
assert.equal(savedScene.canvasId,"new-draft");
assert.equal(savedScene.revision,3);
for (const invalid of [{aspect:"0:0"},{preview:{}},{model:options[1]},{photo:{}}]) {
  await assert.rejects(savePoseScene(poseApi,catalog,{...poseInput,...invalid}));
}
assert.equal(poseDraftCount,1);
assert.throws(() => creationDraft({...input, mode:"avatar",poseReference:images[2]},definitions,ports));
console.log("Ordered pose and character references, isolated scene prompt, single image and draft-only save passed.");

const { reviewInstructions, savedPose, poseHistory, savePoseReview, matchesReview, previousReview } =
  await import("../src/features/mannequin/pose-scene.ts");
const reviewCatalog = await poseCatalog({
  listNodeDefinitions: () => definitions, listNodePortTypes: () => ports,
  listModels: () => [...imageCatalog,{logical_alias:"openai.chat.latest",exact_model_id:"vision",enabled:true,configured:true}],
});
assert.ok(reviewCatalog.reviewer.configured);
const qcText = reviewInstructions(reviewCatalog.reviewPrompt, pair.criteria, "양손과 책의 접촉");
assert.match(qcText,/판단 불가/);
assert.ok(qcText.includes(pair.criteria) && qcText.includes("양손과 책의 접촉"));
const auto = creationDraft({...input,mode:"scenes",photo:coverView(look),poseReference:images[1],poseReview:qcText,
  prompts:[posePrompt(pair.criteria,"독서")]},definitions,ports);
const autoNodes = auto.document.graph.nodes;
assert.deepEqual(autoNodes.map(n=>n.type_key),["asset.select","asset.select","prompt.input","image.generate","image.pose_review"]);
assert.equal(auto.reviewTarget,autoNodes[4].id);
assert.equal(autoNodes[4].config.instructions,qcText);
assert.deepEqual(auto.document.graph.edges.slice(3).map(e=>[e.source,e.target_port]),[
  [autoNodes[3].id,"result"],[autoNodes[0].id,"pose"],[autoNodes[1].id,"appearance"],
]);
const autoGraph = deserializeCanvasDocument(auto.document, definitions, ports);
assert.deepEqual(validateGraph(autoGraph.nodes,autoGraph.edges),[]);
const sampleRun = {id:"run1",graph:autoGraph,node_runs:autoNodes.map(n=>({
  canvas_node_id:n.id, output_artifact_ids:[n.config.artifact_id ?? "scene"],status:"SUCCEEDED",output:{kind:"image",url:n.id+".png"},
}))};
const snap=savedPose(sampleRun,look.images);
assert.equal(snap.sources.result.artifact_id,"scene");
assert.equal(snap.sources.pose.artifact_id,"front");
assert.equal(snap.sources.appearance.artifact_id,"smile");
assert.ok(snap.criteria.includes(pair.criteria) && snap.criteria.includes("독서"));
assert.throws(()=>savedPose(sampleRun,[images[0]]));
assert.throws(()=>savedPose({...sampleRun,node_runs:[]},look.images));
assert.equal(poseHistory([{...autoGraph,name:"Pose",last_run:{id:"run1",created_at:"2026"}}],look.images)[0].id,"run1");
assert.ok(matchesReview(sampleRun,auto.reviewTarget,snap));
assert.ok(!matchesReview(sampleRun,auto.reviewTarget,{...snap,sources:{...snap.sources,pose:images[0]}}));
let savedReviewDoc;
const reviewOnly=await savePoseReview({createCanvas:async(name,document)=>{
  savedReviewDoc=document;
  return {id:"qc",revision:1};
}},reviewCatalog,"아바타",snap,qcText);
assert.equal(reviewOnly.canvasId,"qc");
assert.deepEqual(savedReviewDoc.graph.nodes.map(n=>n.type_key),["asset.select","asset.select","asset.select","image.pose_review"]);
const reviewGraph=deserializeCanvasDocument(savedReviewDoc,definitions,ports);
assert.deepEqual(validateGraph(reviewGraph.nodes,reviewGraph.edges),[]);
assert.equal(stepInputError(reviewGraph.nodes.at(-1),reviewGraph.nodes,reviewGraph.edges),null);
assert.ok(stepInputError(reviewGraph.nodes.at(-1),reviewGraph.nodes,reviewGraph.edges.slice(0,2)));
const oldReview={...reviewGraph,id:"qc",last_run:{id:"review1",status:"SUCCEEDED",created_at:"2026"}};
assert.equal(previousReview([oldReview],snap).reviewTarget,reviewOnly.reviewTarget);
assert.equal(previousReview([oldReview],{...snap,sources:{...snap.sources,result:images[0]}}),undefined);
console.log("Auto review and saved-result-only review preserve the original image roles and criteria.");
