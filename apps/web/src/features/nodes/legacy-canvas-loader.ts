import type { Edge } from "@xyflow/react";
import type { NodeTemplate, StudioFlowNode } from "@/lib/canvas-model";

export const LEGACY_CONFIG_DATA_FIELDS: Record<string, keyof StudioFlowNode["data"]> = {
  resolution: "resolution",
  aspect_ratio: "aspectRatio",
  output_count: "batchSize",
  character_name: "characterName",
  shot_count: "shotCount",
  duration_seconds: "durationSeconds",
  lora_url: "loraUrl",
  lora_scale: "loraScale",
  trigger_word: "triggerWord",
  transition: "transition",
  target_duration_seconds: "targetDurationSeconds",
  source_language: "sourceLanguage",
  separate_music: "separateMusic",
  scene_threshold: "sceneThreshold",
  motion_sample_fps: "motionSampleFps",
  motion_max_width: "motionMaxWidth",
  motion_min_confidence: "motionMinConfidence",
  motion_face_blendshapes: "motionFaceBlendshapes",
  target_language: "targetLanguage",
  voice_name: "voiceName",
  caption_x: "captionX",
  caption_y: "captionY",
  caption_align: "captionAlign",
  caption_font_size: "captionFontSize",
  skill_id: "skillId",
};

/** Read adapter only: loading never upgrades a contract or discards a Node/Edge. */
export function migrateStoredGraph<T extends { nodes: StudioFlowNode[]; edges: Edge[] }>(graph: T, templates: NodeTemplate[] = []): T {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      const version = node.data.contractVersion ?? 1;
      const template = templates.find((item) => item.data.key === node.data.key && (item.data.contractVersion ?? 1) === version);
      if (!template) return { ...node, type: "studio", data: { ...node.data, icon: node.data.icon ?? "brief", kind: node.data.kind ?? "logic", status: node.data.status ?? "BLOCKED", label: node.data.label ?? node.data.key, description: node.data.description ?? "Unavailable Node contract", executable: false } };
      // A saved canonical value must win over a template's default mirror.
      // Existing explicit card values still take precedence for legacy documents.
      const saved = node.data.config ?? {};
      const mirrors = Object.fromEntries(Object.entries(LEGACY_CONFIG_DATA_FIELDS)
        .filter(([key, alias]) => saved[key] !== undefined && node.data[alias] === undefined)
        .map(([key, alias]) => [alias, saved[key]]));
      if (template.data.executable === false) {
        const text = saved.text ?? saved.artifact_id ?? saved.character_id ?? saved.format_id;
        if (typeof text === "string" && node.data.configText === undefined) mirrors.configText = text;
        if (saved.artifact_type && node.data.outputType === undefined) mirrors.outputType = saved.artifact_type;
      }
      return {
        ...node,
        type: "studio",
        data: {
          ...template.data,
          ...node.data,
          ...mirrors,
          contractVersion: template.data.contractVersion ?? node.data.contractVersion,
          definitionDigest: node.data.definitionDigest ?? template.data.definitionDigest,
          config: { ...template.data.config, ...node.data.config },
          inputPorts: template.data.inputPorts,
          outputPorts: template.data.outputPorts,
          inputTypes: template.data.inputTypes,
          requiredInputTypes: template.data.requiredInputTypes,
          multiInputTypes: template.data.multiInputTypes,
          inputsRequired: template.data.inputsRequired,
          executable: template.data.executable,
          waitForInput: template.data.waitForInput,
        },
      };
    }),
    edges: graph.edges.map((edge) => ({ ...edge, type: !edge.type || edge.type === "smoothstep" ? "adaptive" : edge.type })),
  };
}
