import type { ModelRecord, WorkflowInputDefinition } from "./api";

export interface ModelOption {
  value: string;
  label: string;
}

export function selectableModel(model: ModelRecord): boolean {
  return model.enabled !== false && model.status !== "disabled" && !model.unavailable_reason;
}

export function registryModelOptions(models: ModelRecord[], provider: string, modalities: string[]): ModelOption[] {
  return models
    .filter((model) => selectableModel(model) && model.logical_alias.startsWith(`${provider}.`) && modalities.includes(model.modality))
    .map((model) => ({ value: model.logical_alias, label: model.exact_model_id || model.logical_alias }));
}

export function workflowModelOptions(input: WorkflowInputDefinition, models: ModelRecord[]): string[] {
  const allowed = input.options ?? (input.validation?.options as Array<string | number> | undefined);
  const aliases = models.filter(selectableModel).map(model => model.logical_alias);
  return allowed?.length ? allowed.map(String).filter(alias => aliases.includes(alias)) : aliases;
}
