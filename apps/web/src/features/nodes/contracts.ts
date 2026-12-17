import type { NodeDefinitionRecord, NodePortTypeRegistryRecord } from "@/lib/api";
import type { IconName, NodeTemplate } from "@/lib/canvas-model";
import type { PortType } from "@/lib/types";

export function nodeHumanGateMode(definition: NodeDefinitionRecord | undefined): "approve" | "select_artifact" | undefined {
  if (definition?.execution.kind !== "human_gate") return undefined;
  if (definition.execution.approval_schema) return "approve";
  const outputTypes = new Set(definition.ports.outputs.map((port) => port.type));
  return definition.ports.inputs.some((port) => port.multiple && outputTypes.has(port.type)) ? "select_artifact" : "approve";
}

export function legacyPortType(typeId: string, registry: NodePortTypeRegistryRecord): PortType {
  const type = registry.types.find((item) => item.id === typeId);
  if (!type) throw new Error(`Unsupported registry port type: ${typeId}`);
  return type.legacy_type as PortType;
}

// The original story plan consumes three images. Studio and avatar plans consume four.
// These are authoring hints for the existing executor, outside the frozen port schema.
export function referenceImageLimit(definition: NodeDefinitionRecord) {
  if (definition.artifact_contract.output_role !== "generated_character") return;
  return definition.config_schema.properties.shot_style ? 4 : 3;
}

export function nodeTemplateFromDefinition(definition: NodeDefinitionRecord, registry: NodePortTypeRegistryRecord): NodeTemplate {
  const config = Object.fromEntries(Object.entries(definition.config_schema.properties).flatMap(([key, field]) => field.default === undefined ? [] : [[key, field.default]]));
  const inputTypes = definition.ports.inputs.map((port) => legacyPortType(port.type, registry));
  const requiredInputTypes = definition.ports.inputs.filter((port) => port.required).map((port) => legacyPortType(port.type, registry));
  const multiInputTypes = definition.ports.inputs.filter((port) => port.multiple).map((port) => legacyPortType(port.type, registry));
  const output = definition.ports.outputs[0];
  const legacyConfig = {
    resolution: config.resolution,
    aspectRatio: config.aspect_ratio,
    batchSize: config.output_count,
    characterName: config.character_name,
    shotCount: config.shot_count,
    durationSeconds: config.duration_seconds,
    loraUrl: config.lora_url,
    loraScale: config.lora_scale,
    triggerWord: config.trigger_word,
    transition: config.transition,
    targetDurationSeconds: config.target_duration_seconds,
    sourceLanguage: config.source_language,
    separateMusic: config.separate_music,
    sceneThreshold: config.scene_threshold,
    targetLanguage: config.target_language,
    voiceName: config.voice_name,
    skillId: config.skill_id,
    configText: config.text ?? config.artifact_id ?? config.character_id,
  } as Partial<NodeTemplate["data"]>;
  const modelProvider = definition.execution.model_alias.split(".", 1)[0];
  return {
    id: `registry-${definition.type_key.replaceAll(".", "-")}-v${definition.contract_version}`,
    label: definition.display.label,
    group: definition.display.category,
    data: {
      key: definition.type_key,
      label: definition.display.label,
      description: definition.display.description,
      icon: definition.display.icon as IconName,
      kind: definition.execution.kind === "source" ? "input" : definition.execution.kind === "provider" ? "generate" : definition.execution.kind === "human_gate" ? "review" : "logic",
      inputPorts: definition.ports.inputs.map((port) =>
        port.multiple && definition.artifact_contract.input_roles[port.type] === "reference_image"
          ? { ...port, referenceLimit: referenceImageLimit(definition) } : port),
      outputPorts: definition.ports.outputs.map((port) => ({ ...port, legacyType: legacyPortType(port.type, registry) })),
      inputTypes,
      requiredInputTypes,
      multiInputTypes,
      outputType: output ? legacyPortType(output.type, registry) : undefined,
      provider: definition.execution.kind === "provider" ? modelProvider : definition.execution.provider,
      model: definition.execution.model_alias,
      cost: definition.display.cost_label,
      contractVersion: definition.contract_version,
      definitionDigest: definition.definition_digest,
      config,
      executable: definition.execution.kind !== "source",
      waitForInput: definition.execution.kind === "human_gate",
      ...legacyConfig,
    },
  };
}

export function latestNodeTemplates(definitions: NodeDefinitionRecord[], registry: NodePortTypeRegistryRecord): NodeTemplate[] {
  const latest = new Map<string, NodeDefinitionRecord>();
  for (const definition of definitions.filter((item) => item.lifecycle === "ACTIVE")) {
    const current = latest.get(definition.type_key);
    if (!current || definition.contract_version > current.contract_version) latest.set(definition.type_key, definition);
  }
  return [...latest.values()]
    .sort((a, b) => a.display.category.localeCompare(b.display.category) || a.display.label.localeCompare(b.display.label))
    .map((definition) => nodeTemplateFromDefinition(definition, registry));
}
