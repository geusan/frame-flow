import { creationDraft, creationOptions, poseReviewContract, poseReviewDraft, type PoseReviewSources } from "@/components/characters/canvas-draft";
import type { View } from "@/components/characters/library-model";
import { modelOptionsForDefinition, type NodeModelOption } from "@/features/nodes/model-options";
import type { CanvasDocument, CanvasRunRecord, frameflowApi, PoseFile } from "@/lib/api";

type CatalogApi = Pick<typeof frameflowApi, "listNodeDefinitions" | "listNodePortTypes" | "listModels">;
export async function poseCatalog(api: CatalogApi) {
  const [definitions, ports, models] = await Promise.all([
    api.listNodeDefinitions(), api.listNodePortTypes(), api.listModels(),
  ]);
  const { options, preferred, definition } = creationOptions("scenes", definitions, models);
  const aspects = (definition?.config_schema.properties.aspect_ratio.enum ?? []).filter((a): a is string => typeof a === "string" && /^\d+:\d+$/.test(a));
  const review = definitions.find(d => d.type_key === poseReviewContract.key
    && d.contract_version === poseReviewContract.version && d.lifecycle === "ACTIVE");
  const reviewer = modelOptionsForDefinition(review, models).find(m => m.value === review?.execution.model_alias);
  const reviewPrompt = review?.config_schema.properties.instructions.default;
  return { definitions, ports, options, preferred, aspects, reviewer, reviewPrompt: typeof reviewPrompt === "string" ? reviewPrompt : "" };
}

export type PoseCatalog = Awaited<ReturnType<typeof poseCatalog>>;

type SceneInput = {
  name: string;
  photo: View;
  model: NodeModelOption;
  criteria: string;
  scene: string;
  aspect: string;
  preview: PoseFile;
  review?: string;
};

const poseMarker = "1번 이미지가 자세와 카메라 구도의 기준입니다.";
export const poseCriteria = (criteria: string, scene: string) =>
  [criteria, scene.trim() && "[장면과 연출]\n" + scene.trim()].filter(Boolean).join("\n\n");

export function posePrompt(criteria: string, scene: string) {
  return [
    "참조 이미지는 순서대로 역할이 다릅니다. 완성된 장면 한 장을 생성하세요.",
    poseMarker + " 머리와 몸통의 방향, 어깨·팔꿈치·손목·골반·무릎·발의 위치, 인물 크기와 여백, 화면 밖으로 잘린 부분까지 그대로 맞추세요. 좌우를 반전하지 마세요.",
    "2번 이미지의 캐릭터가 1번의 자세를 취하도록 얼굴, 피부, 머리, 고유한 특징과 표현 스타일을 적용하세요. 별도 지시가 없으면 2번의 의상을 1번의 체형에 맞추세요. 2번의 자세와 배경은 따르지 마세요.",
    "장면 설명과 자세가 충돌하면 1번의 자세를 우선하고, 소품과 배경을 인물의 위치에 맞추세요. 신체 치수는 비례를 구성하는 참고값으로 사용하세요. 좌우는 인물 기준입니다.",
    "마네킹의 재질이나 이음새, 포즈 가이드, 치수, 설명 문구는 결과에 표시하지 마세요. 손가락과 소품의 접촉은 자연스럽게 완성하세요.",
    poseCriteria(criteria, scene),
  ].filter(Boolean).join("\n\n");
}

// Only reference the saved PNG. Editor state and 3D files stay outside the execution graph.
export async function savePoseScene(api: Pick<typeof frameflowApi, "createCanvas">,
  catalog: PoseCatalog, input: SceneInput) {
  if (!input.model.configured || !catalog.aspects.includes(input.aspect) || !input.photo.artifact_id
    || !input.preview.artifact_id || !input.preview.url) throw new Error("참조 이미지와 생성 설정을 확인하세요.");
  const asset = input.preview;
  const { document, targets, reviewTarget } = creationDraft({
    mode: "scenes", name: input.name, photo: input.photo, model: input.model, aspect: input.aspect,
    poseReference: { artifact_id: asset.artifact_id, url: asset.url, role: "pose" },
    prompts: [posePrompt(input.criteria, input.scene)], poseReview: input.review,
  }, catalog.definitions, catalog.ports);
  const title = (input.name + " · 포즈 이미지").slice(0, 120);
  const canvas = await api.createCanvas(title, document);
  return { canvasId: canvas.id, revision: canvas.revision, title, target: targets[0], reviewTarget };
}

export function reviewInstructions(template: string, criteria: string, focus: string) {
  return [template.trim(), criteria.trim(), focus.trim() && "[중점 검수 사항]\n" + focus.trim()].filter(Boolean).join("\n\n");
}

type SnapshotNode = { id: string; data: { configText?: string; config?: { text?: string } } };
type SnapshotEdge = { source: string; target: string; targetHandle: string };
const promptText = (node: SnapshotNode) => node.data?.configText || node.data?.config?.text || "";

// Only use the mutable document to find candidates. Fetch the actual images
// and criteria from the frozen run, even if its draft has since been edited.
export function poseHistory(canvases: CanvasDocument[], photos: View[]) {
  const ids = new Set(photos.map(view => view.artifact_id));
  return canvases.flatMap(canvas => {
    const nodes = canvas.nodes as SnapshotNode[];
    if (!canvas.last_run || !nodes.some(node => ids.has(node.data?.configText ?? ""))
      || !nodes.some(node => promptText(node).includes(poseMarker))) return [];
    return [{ id: canvas.last_run.id, name: canvas.name, created: canvas.last_run.created_at }];
  }).sort((a, b) => b.created.localeCompare(a.created));
}

export type SavedPose = { runId: string; sources: PoseReviewSources; criteria: string };

export function savedPose(run: CanvasRunRecord, photos: View[]): SavedPose {
  const nodes = run.graph.nodes as SnapshotNode[];
  const edges = run.graph.edges as SnapshotEdge[];
  const view = (id: string, role: string): View | undefined => {
    const source = run.node_runs.find(v => v.canvas_node_id === id);
    if (!source || source.status !== "SUCCEEDED" || source.output.kind !== "image"
      || source.output_artifact_ids.length !== 1 || !source.output.url) return;
    return { role, artifact_id: source.output_artifact_ids[0], url: source.output.url };
  };
  const matches: SavedPose[] = [];
  for (const node of nodes) {
    const prompt = promptText(node);
    if (!prompt.includes(poseMarker)) continue;
    const refs = edges.filter(e => e.target === node.id && e.targetHandle === "images");
    const outputs = edges.filter(e => e.source === node.id && e.targetHandle === "prompt");
    if (refs.length !== 2 || outputs.length !== 1) continue;
    const result = view(outputs[0].target, "result");
    const pose = view(refs[0].source, "pose");
    const appearance = view(refs[1].source, "appearance");
    const start = prompt.indexOf("[캐릭터 설정]");
    if (!result || !pose || !appearance || start < 0 || !photos.some(item => item.artifact_id === appearance.artifact_id)) continue;
    matches.push({ runId: run.id, sources: { result, pose, appearance }, criteria: prompt.slice(start) });
  }
  if (matches.length !== 1) throw new Error("해당 실행에서 생성 결과 한 장과 두 참조 이미지를 확인할 수 없습니다.");
  return matches[0];
}

export async function savePoseReview(api: Pick<typeof frameflowApi, "createCanvas">, catalog: PoseCatalog,
  name: string, saved: SavedPose, instructions: string) {
  const { document, target, reviewTarget } = poseReviewDraft(saved.sources, instructions, catalog.definitions, catalog.ports);
  const title = (name + " · 포즈 검수").slice(0, 120);
  const canvas = await api.createCanvas(title, document);
  return { canvasId: canvas.id, revision: canvas.revision, title, target, reviewTarget };
}

export type PoseJob = { canvasId: string; runId?: string; target: string; reviewTarget?: string; uncertain?: boolean };

// Find a matching report by all three inputs. Never pair a different result
// with the same character or rely on the canvas title.
export function previousReview(canvases: CanvasDocument[], source: SavedPose): PoseJob | undefined {
  const roles = ["result", "pose", "appearance"] as const;
  const recent = canvases.filter(c => c.last_run?.status === "SUCCEEDED")
    .sort((a, b) => b.last_run!.created_at.localeCompare(a.last_run!.created_at));
  for (const canvas of recent) {
    const edges = canvas.edges as SnapshotEdge[];
    const nodes = canvas.nodes as SnapshotNode[];
    for (const edge of edges.filter(item => item.targetHandle === "result")) {
      const match = roles.every(role => {
        const link = edges.find(item => item.target === edge.target && item.targetHandle === role);
        return link && (role === "result" && canvas.last_run?.id === source.runId
          || nodes.find(n => n.id === link.source)?.data.configText === source.sources[role].artifact_id);
      });
      if (match) return { canvasId: canvas.id, runId: canvas.last_run?.id, target: edge.source, reviewTarget: edge.target };
    }
  }
}

export function matchesReview(run: CanvasRunRecord, target: string, source: SavedPose) {
  const edges = run.graph.edges as SnapshotEdge[];
  return (["result", "pose", "appearance"] as const).every(role => {
    const link = edges.find(e => e.target === target && e.targetHandle === role);
    const image = link && run.node_runs.find(item => item.canvas_node_id === link.source);
    return image?.output_artifact_ids[0] === source.sources[role].artifact_id;
  });
}
