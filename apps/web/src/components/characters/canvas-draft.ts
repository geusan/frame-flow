import type { Edge } from "@xyflow/react";
import { latestNodeTemplates, nodeTemplateFromDefinition, referenceImageLimit } from "@/features/nodes/contracts";
import { modelOptionsForDefinition, newNodeData, type NodeModelOption } from "@/features/nodes/model-options";
import { serializeCanvasDocument } from "@/features/nodes/canvas-document-adapter";
import { migrateStoredGraph } from "@/features/nodes/legacy-canvas-loader";
import { nodeConnectionCompatible } from "@/features/nodes/port-contracts";
import type { CanvasDocument, CharacterRecord, ModelRecord, NodeDefinitionRecord, NodePortTypeRegistryRecord } from "@/lib/api";
import { canvasElementTemplates, createNodeFromTemplate, refreshReadyStatuses, type StudioFlowNode } from "@/lib/canvas-model";
import { coverView, type View } from "./library-model";
import type { PromptAction } from "./profile-prompts";

export type CharacterAction = { kind: "character" } | { kind: "lora"; text?: string } | PromptAction;

export const poseReviewContract = { key: "image.pose_review", version: 1 } as const;
export type PoseReviewSources = { result: View; pose: View; appearance: View };

function draftBuilder(definitions: NodeDefinitionRecord[], ports: NodePortTypeRegistryRecord, canvas?: CanvasDocument) {
  const templates = latestNodeTemplates(definitions, ports);
  const existing = canvas?.nodes as StudioFlowNode[] | undefined ?? [];
  const x = existing.reduce((right, node) => Math.max(right, node.position.x + (node.width ?? 340) + 80), 0);
  const y = existing.reduce((top, node) => Math.min(top, node.position.y), existing[0]?.position.y ?? 0);
  const nodes: StudioFlowNode[] = [];
  const edges: Edge[] = [];
  const add = (type: string, dx: number, dy: number) => {
    const template = templates.find(item => item.data.key === type);
    const node = template && createNodeFromTemplate(template.id, { x: x + dx, y: y + dy }, existing.length + nodes.length, templates);
    if (!node) throw new Error("필요한 노드가 등록되어 있지 않습니다. 캔버스를 확인해 주세요.");
    nodes.push(node);
    return node;
  };
  function connect(source: StudioFlowNode, target: StudioFlowNode, inputKey: string) {
    const output = source.data.outputPorts?.[0];
    const input = target.data.inputPorts?.find(port => port.key === inputKey);
    const edge = {
      id: `edge-${source.id}-${target.id}`, source: source.id, target: target.id,
      sourceHandle: output?.key, targetHandle: input?.key,
    };
    if (!input || !output || !nodeConnectionCompatible(edge, nodes, definitions, ports)) {
      throw new Error("노드의 입력과 출력이 호환되지 않습니다.");
    }
    edges.push(edge);
  }
  function imageSource(image: View, title: string, dy = 0) {
    const source = add("asset.select", 0, dy);
    source.data = {
      ...source.data, status: "SUCCEEDED", configText: image.artifact_id,
      config: { ...source.data.config, artifact_id: image.artifact_id, artifact_type: "Image" },
      outputType: "Image", outputArtifactIds: [image.artifact_id], preview: title,
      output: { kind: "image", title, url: image.url },
    };
    return source;
  }
  function addPrompt(text: string, dx: number, dy = 0) {
    const prompt = add("prompt.input", dx, dy);
    prompt.data = { ...prompt.data, configText: text, config: { ...prompt.data.config, text } };
    return prompt;
  }
  function addReview(image: StudioFlowNode, instructions: string, dx: number) {
    const review = add("image.describe", dx, 0);
    // The optional prompt port is appended after analysis. Only instructions reach the vision model.
    review.data.config = { ...review.data.config, instructions };
    connect(image, review, "image");
  }

  function addPoseReview(result: StudioFlowNode, pose: StudioFlowNode, appearance: StudioFlowNode,
    instructions: string, dx: number, dy: number) {
    const review = add(poseReviewContract.key, dx, dy);
    if (review.data.contractVersion !== poseReviewContract.version || !instructions.trim()) {
      throw new Error("검수 설정을 확인하세요.");
    }
    review.data.config = { ...review.data.config, instructions };
    connect(result, review, "result");
    connect(pose, review, "pose");
    connect(appearance, review, "appearance");
    return review.id;
  }
  return { add, connect, imageSource, addPrompt, addReview, addPoseReview, nodes, edges, existing };
}

function pinnedReviewCatalog(definitions: NodeDefinitionRecord[]) {
  return definitions.filter(item => item.type_key !== poseReviewContract.key
    || (item.lifecycle === "ACTIVE" && item.contract_version === poseReviewContract.version));
}

// A review of a saved result has no generator in its graph, even on a cache miss.
export function poseReviewDraft(sources: PoseReviewSources, instructions: string,
  definitions: NodeDefinitionRecord[], ports: NodePortTypeRegistryRecord) {
  const ids = [sources.result.artifact_id, sources.pose.artifact_id, sources.appearance.artifact_id];
  if (new Set(ids).size !== 3 || ids.some(id => !id)) throw new Error("서로 다른 검수 이미지 세 장이 필요합니다.");
  const catalog = pinnedReviewCatalog(definitions);
  const { imageSource, addPoseReview, nodes, edges } = draftBuilder(catalog, ports);
  const result = imageSource(sources.result, "1 · 생성 결과");
  const pose = imageSource(sources.pose, "2 · 마네킹 포즈", 780);
  const appearance = imageSource(sources.appearance, "3 · 캐릭터 외형", 1560);
  const reviewTarget = addPoseReview(result, pose, appearance, instructions, 480, 850);
  const document = serializeCanvasDocument(refreshReadyStatuses(nodes, edges), edges, catalog);
  return { document, target: result.id, reviewTarget };
}

export type CreationMode = "avatar" | "scenes";
export const avatarAngles = ["정면 전신", "정면 얼굴", "왼쪽 45°", "오른쪽 45°", "왼쪽 측면", "오른쪽 측면", "뒷모습", "미소"];
const creationContracts = {
  avatar: { key: "character.generate", version: 3 },
  scenes: { key: "image.generate", version: 1 },
} as const;

export function creationOptions(mode: CreationMode, definitions: NodeDefinitionRecord[], models: ModelRecord[]) {
  const contract = creationContracts[mode];
  const definition = definitions.find(item => item.lifecycle === "ACTIVE"
    && item.type_key === contract.key && item.contract_version === contract.version);
  const catalog = new Map(models.filter(item => item.modality === "image").map(item => [item.logical_alias, item]));
  const compatible = modelOptionsForDefinition(definition, [...catalog.values()]);
  // Synced and built-in aliases can refer to one model. Keep the configured/default alias for new drafts.
  const unique = new Map<string, NodeModelOption>();
  for (const item of compatible) {
    if (!item.configurationKnown) continue;
    const key = [item.provider, item.label].join("/");
    const previous = unique.get(key);
    if (!previous || (!previous.configured && item.configured)
      || (previous.configured === item.configured && item.value === definition?.execution.model_alias)) {
      unique.set(key, item);
    }
  }
  const options = [...unique.values()];
  const preferred = options.find(item => item.configured && item.value === definition?.execution.model_alias)
    ?? options.find(item => item.configured) ?? options[0];
  const providers = [...new Set(options.map(item => item.provider))].map(provider => {
    const models = options.filter(item => item.provider === provider);
    const first = preferred?.provider === provider ? preferred : models.find(item => item.configured) ?? models[0];
    return { provider, label: catalog.get(first.value)?.provider ?? provider, first, models };
  });
  return { definition, options, preferred, providers };
}

export interface CreationInput {
  mode: CreationMode;
  name: string;
  photo: View;
  additionalPhotos?: View[];
  poseReference?: View;
  poseReview?: string;
  prompts: string[];
  model: NodeModelOption;
  aspect: string;
}

export function creationDraft(input: CreationInput, definitions: NodeDefinitionRecord[], ports: NodePortTypeRegistryRecord) {
  const { mode, photo, prompts, model, aspect } = input;
  const name = input.name.trim();
  if (!photo.artifact_id || !name || name.length > 160) throw new Error("기준 이미지와 이름을 확인해 주세요.");
  if (!prompts.length || prompts.length > (mode === "avatar" ? 1 : 4) || prompts.some(text => !text.trim() || text.length > 12000)) {
    throw new Error("생성할 이미지마다 프롬프트를 작성해 주세요.");
  }
  const contract = creationContracts[mode];
  const definition = definitions.find(item => item.lifecycle === "ACTIVE" && item.type_key === contract.key
    && item.contract_version === contract.version);
  if (!definition || !model.configured || !definition.execution.model_families.some(prefix => model.value.startsWith(prefix))
      || !definition.config_schema.properties.aspect_ratio.enum?.includes(aspect)) {
    throw new Error("이미지 생성 모델과 화면 비율을 다시 확인해 주세요.");
  }
  const pose = input.poseReference;
  if (input.poseReview !== undefined && !pose) throw new Error("검수할 포즈가 없습니다.");
  if (pose && (mode !== "scenes" || prompts.length !== 1 || input.additionalPhotos?.length)) {
    throw new Error("포즈 장면에는 포즈 한 장과 캐릭터 사진 한 장을 사용하세요.");
  }
  const photos = pose ? [pose, photo] : [photo, ...(input.additionalPhotos ?? [])];
  const limit = pose ? 2 : referenceImageLimit(definition) ?? 1;
  if (photos.length > limit || photos.some(item => !item.artifact_id)
      || new Set(photos.map(item => item.artifact_id)).size !== photos.length) {
    throw new Error(`서로 다른 참고 이미지를 최대 ${limit}장까지 선택해 주세요.`);
  }
  // Pin the selected contract. A future default must not change this preset.
  const catalog = (input.poseReview === undefined ? definitions : pinnedReviewCatalog(definitions))
    .filter(item => item.type_key !== contract.key || item === definition);
  const { add, connect, imageSource, addPrompt, addPoseReview, nodes, edges } = draftBuilder(catalog, ports);
  // Reserve the rendered height of the pose preview before its PNG loads.
  const [w, h] = aspect.split(":").map(Number);
  const poseSpacing = Math.ceil((260 + 292 * h / w) / 20) * 20;
  const sources = photos.map((image, i) => pose ? imageSource(image, i === 0 ? "1 · 자세와 구도" : "2 · " + name + " 외형", i * poseSpacing)
    : photos.length === 1 ? imageSource(image, name)
    : imageSource(image, `${name} · 참고 이미지 ${i + 1}`, 320 + i * 460));
  let reviewTarget: string | undefined;
  const targets = prompts.map((text, index) => {
    const isAvatar = mode === "avatar";
    const row = pose ? Math.round(poseSpacing * .44) : index * 460;
    const prompt = addPrompt(isAvatar || pose ? text.trim() : [
      "참조 이미지 속 캐릭터의 얼굴, 신체 비율과 고유한 특징을 유지하세요. 요청한 장면을 한 장의 이미지로 표현하세요.",
      text.trim(),
    ].join("\n\n"), isAvatar ? 0 : 460, isAvatar && sources.length === 1 ? 420 : row);
    const target = add(contract.key, isAvatar ? 480 : 920, isAvatar ? 150 + (sources.length - 1) * 230 : row + (pose ? 200 : 0));
    target.data = {
      ...target.data, model: model.value, provider: model.provider, aspectRatio: aspect,
      config: { ...target.data.config, aspect_ratio: aspect, ...(isAvatar ? { character_name: name, shot_count: 8 } : { output_count: 1 }) },
      ...(isAvatar ? { characterName: name, shotCount: 8 } : { batchSize: 1 }),
    };
    for (const source of sources) connect(source, isAvatar ? target : prompt, "images");
    connect(prompt, target, "prompt");
    if (pose) prompt.data.status = "SUCCEEDED";
    if (input.poseReview !== undefined) {
      reviewTarget = addPoseReview(target, sources[0], sources[1], input.poseReview, 1380, row + 200);
    }
    return target.id;
  });
  const prepared = pose ? refreshReadyStatuses(nodes, edges) : nodes;
  return { targets, reviewTarget, document: serializeCanvasDocument(prepared, edges, catalog) };
}

export function characterDraft(
  character: CharacterRecord, action: CharacterAction, canvas: CanvasDocument | undefined,
  definitions: NodeDefinitionRecord[], ports: NodePortTypeRegistryRecord, models: ModelRecord[] = [],
) {
  const { add, connect, imageSource, addPrompt, addReview, nodes, edges, existing } = draftBuilder(definitions, ports, canvas);
  if (action.kind === "review") {
    addReview(imageSource(action.image, "검수 대상"), action.text, 450);
  } else if (action.kind === "generation") {
    const photo = coverView(character);
    const source = photo && imageSource(photo, character.name);
    const dx = source ? 450 : 0;
    const prompt = addPrompt(action.text, dx);
    if (source) connect(source, prompt, "images");
    const target = add("image.generate", dx + 450, 0);
    connect(prompt, target, "prompt");
    if (action.review) addReview(target, action.review, dx + 900);
  } else {
    const source = add("character.select", 0, action.kind === "lora" ? 370 : 0);
    source.data = {
      ...source.data, status: "SUCCEEDED", configText: character.id, config: { ...source.data.config, character_id: character.id },
      preview: character.name, outputArtifactIds: [character.id],
      output: { kind: "image", title: character.name, url: coverView(character)?.url ?? character.cover_url, characterId: character.id },
    };
    if (action.kind === "lora") {
      if (character.lora?.status !== "READY") throw new Error("아직 학습이 완료되지 않았습니다.");
      const prompt = addPrompt(action.text ?? "", 0);
      const target = add("lora.image.generate", 450, 170);
      connect(source, target, "character");
      connect(prompt, target, "prompt");
    }
  }
  for (const node of nodes) node.data = newNodeData(node.data, definitions, models);
  const addition = serializeCanvasDocument(nodes, edges, definitions);
  if (!canvas) return addition;
  let document = canvas.document;
  if (!document) {
    const legacy = migrateStoredGraph({ nodes: existing, edges: canvas.edges as Edge[] }, [
      ...canvasElementTemplates, ...definitions.map(definition => nodeTemplateFromDefinition(definition, ports)),
    ]);
    document = serializeCanvasDocument(legacy.nodes, legacy.edges, definitions);
  }
  // Append the new serialized fragment without reinterpreting existing definitions or runtime snapshots.
  const { graph, runtime } = document;
  const offset = graph.nodes.length + graph.elements.length;
  return {
    ...document,
    graph: {
      ...graph, edges: [...graph.edges, ...addition.graph.edges],
      nodes: [...graph.nodes, ...addition.graph.nodes.map((node, i) => ({ ...node, ui: { ...node.ui as object, order: offset + i } }))],
    },
    runtime: { ...runtime, nodes: { ...runtime.nodes, ...addition.runtime.nodes } },
  };
}
