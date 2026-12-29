import { serializeCanvasDocument } from "@/features/nodes/canvas-document-adapter";
import { nodeTemplateFromDefinition } from "@/features/nodes/contracts";
import { modelOptionsForDefinition } from "@/features/nodes/model-options";
import { nodeConnectionCompatible } from "@/features/nodes/port-contracts";
import { createNodeFromTemplate } from "@/lib/canvas-model";
import type { frameflowApi, ModelRecord, NodeDefinitionRecord, NodePortTypeRegistryRecord } from "@/lib/api";

type Studio = Pick<typeof frameflowApi, "listNodeDefinitions" | "listNodePortTypes" | "listModels" | "createCanvas" | "createCanvasRun">;

export function catalog(definitions: NodeDefinitionRecord[], ports: NodePortTypeRegistryRecord, models: ModelRecord[]) {
  // This authoring preset pins both existing contracts, independent of future library defaults.
  const registry = new Map(definitions.filter(d => d.lifecycle === "ACTIVE").map(d => [`${d.type_key}@${d.contract_version}`, d]));
  const prompt = registry.get("prompt.input@1");
  const generator = registry.get("video.generate@1");
  if (!prompt || !generator) throw new Error("영상 생성에 필요한 캔버스 노드를 사용할 수 없습니다.");
  const options = modelOptionsForDefinition(generator, models.filter(m => m.modality === "video")).filter(m => m.configurationKnown);
  const preferred = options.find(m => m.configured && m.value === generator.execution.model_alias)
    ?? options.find(m => m.configured) ?? options[0];
  return { prompt, generator, ports, options, preferred, fields: generator.config_schema.properties };
}

export type Catalog = ReturnType<typeof catalog>;
export type Generation = { text: string; model: string; aspect: string; resolution: string; duration: number };

export function videoDraft(c: Catalog, input: Generation) {
  const text = input.text.trim();
  const model = c.options.find(option => option.configured && option.value === input.model);
  if (!text || text.length > (c.prompt.config_schema.properties.text.maxLength ?? Infinity)) throw new Error("영상 설명을 확인해 주세요.");
  if (!model || !c.fields.aspect_ratio.enum?.includes(input.aspect) || !c.fields.resolution.enum?.includes(input.resolution)
      || !c.fields.duration_seconds.enum?.includes(input.duration)) throw new Error("모델과 영상 설정을 확인해 주세요.");
  const definitions = [c.prompt, c.generator];
  const templates = definitions.map(d => nodeTemplateFromDefinition(d, c.ports));
  const [prompt, target] = templates.map((template, i) => createNodeFromTemplate(template.id, { x: i * 460, y: 0 }, i, templates));
  if (!prompt || !target) throw new Error("영상 캔버스를 구성할 수 없습니다.");
  prompt.data.configText = text;
  target.data = { ...target.data, model: model.value, provider: model.provider, aspectRatio: input.aspect,
    resolution: input.resolution, durationSeconds: input.duration };
  const edge = { id: `edge-${prompt.id}-${target.id}`, source: prompt.id, target: target.id,
    sourceHandle: c.prompt.ports.outputs[0].key, targetHandle: c.generator.ports.inputs.find(port => port.required)?.key };
  const nodes = [prompt, target];
  if (!nodeConnectionCompatible(edge, nodes, definitions, c.ports)) throw new Error("프롬프트를 영상 생성에 연결할 수 없습니다.");
  return serializeCanvasDocument(nodes, [edge], definitions);
}

export function videoCreation(studio: Studio) {
  return {
    async load() {
      return catalog(...await Promise.all([studio.listNodeDefinitions(), studio.listNodePortTypes(), studio.listModels()]));
    },
    async start(c: Catalog, input: Generation, saved: (id: string) => void) {
      const name = `YouTube · ${input.text.trim().replace(/\s+/g, " ").slice(0, 68)}`;
      const canvas = await studio.createCanvas(name, videoDraft(c, input));
      saved(canvas.id);
      return studio.createCanvasRun({ canvas_id: canvas.id, canvas_revision: canvas.revision, name });
    },
  };
}
