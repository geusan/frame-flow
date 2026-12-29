import type { ModelRecord, NodeDefinitionRecord } from "@/lib/api";
import type { ProviderName, StudioNodeData } from "@/lib/canvas-model";
import { selectableModel } from "@/lib/model-options";

export interface NodeModelOption {
  value: string;
  label: string;
  provider: ProviderName;
  configured: boolean;
  configurationKnown: boolean;
}

const providerLabels: Record<string, string> = { google: "Google", openai: "OpenAI", xai: "xAI", fal: "fal.ai", tripo: "Tripo", chatgpt: "ChatGPT", claude: "Claude" };

export function providerForModelAlias(alias?: string): ProviderName | undefined {
  return alias?.split(".", 1)[0] || undefined;
}

export function modelOptionsForDefinition(definition: NodeDefinitionRecord | undefined, models: ModelRecord[]): NodeModelOption[] {
  if (!definition || !["provider", "composite"].includes(definition.execution.kind)) return [];
  const { kind, model_families: families, model_alias: fixed } = definition.execution;
  if (kind === "composite" && !families?.length) return [];
  return models
    .filter((model) => selectableModel(model) && (families?.length
      ? families.some((family) => model.logical_alias.startsWith(family))
      : model.logical_alias === fixed))
    .map((model) => ({
      value: model.logical_alias,
      label: model.exact_model_id || model.logical_alias,
      provider: providerForModelAlias(model.logical_alias) ?? definition.execution.provider,
      configured: model.configured,
      configurationKnown: true,
    }));
}

export function providerOptionsForDefinition(definition: NodeDefinitionRecord | undefined, models: ModelRecord[]): Array<{ value: ProviderName; label: string }> {
  const providers = new Set(modelOptionsForDefinition(definition, models).map((model) => model.provider));
  return [...providers].map((provider) => ({ value: provider, label: providerLabels[provider] ?? provider }));
}

export function modelSelectionError(data: StudioNodeData, models: ModelRecord[]): string | undefined {
  const alias = String(data.config?.model_alias ?? data.model ?? "");
  const current = models.find(model => model.logical_alias === alias || model.logical_alias === `google.${alias}`);
  if (!current || selectableModel(current)) return;
  const reason = current.unavailable_reason || (current.enabled ? "공급사 연결이 필요합니다." : "비활성화된 모델입니다.");
  return `${current.exact_model_id} · ${reason} 다른 모델을 선택하세요.`;
}

// Only a newly inserted node can receive an alternative to its manifest default.
// Loading, duplicating or saving an existing node must preserve the chosen alias.
export function newNodeModel(definition: NodeDefinitionRecord, models: ModelRecord[]): NodeModelOption | undefined {
  const allowed = definition.config_schema.properties.model_alias?.enum;
  const options = modelOptionsForDefinition(definition, models).filter(model => !allowed || allowed.includes(model.value));
  const preferred = definition.execution.model_alias;
  return options.find(model => model.value === preferred)
    ?? options.find(model => model.provider === providerForModelAlias(preferred) && model.configured)
    ?? options.find(model => model.configured);
}

export function newNodeData(data: StudioNodeData, definitions: NodeDefinitionRecord[], models: ModelRecord[]): StudioNodeData {
  const definition = definitions.find(item => item.type_key === data.key && item.contract_version === data.contractVersion);
  if (!definition || !models.length) return data;
  const model = newNodeModel(definition, models);
  if (!model || model.value === data.model) return data;
  return {
    ...data, model: model.value, provider: model.provider,
    ...(definition.config_schema.properties.model_alias ? { config: { ...data.config, model_alias: model.value } } : {}),
  };
}
