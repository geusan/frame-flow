import type { ExperimentRun, NodeDefinitionRecord } from "@/lib/api";
import type { StudioFlowNode } from "@/lib/canvas-model";

export function canRestoreExperiment(node: StudioFlowNode, experiment: ExperimentRun, definition?: NodeDefinitionRecord): boolean {
  // A cleared stale result marks a replaced branch, not a missing UI snapshot.
  if (node.data.status === "STALE" && !node.data.lastExperimentId) return false;
  return compatibleExecution(node, experiment, definition);
}

function compatibleExecution(node: StudioFlowNode, experiment: ExperimentRun, definition?: NodeDefinitionRecord) {
  if (node.data.key !== experiment.node_key) return false;
  if (definition && definition.execution.executor !== "legacy-compatibility") {
    const revision = definition.execution.revision;
    if (experiment.execution_mode !== revision && !experiment.execution_mode.startsWith(`${revision}+`)) return false;
  }
  return true;
}

export function canApplyExperiment(node: StudioFlowNode, experiment: ExperimentRun, definition?: NodeDefinitionRecord): boolean {
  if (!definition || node.id !== experiment.node_id || experiment.status !== "SUCCEEDED" || !experiment.output_artifact_ids?.length) return false;
  if (definition.contract_version !== (node.data.contractVersion ?? 1) || definition.type_key !== node.data.key) return false;
  if (node.data.definitionDigest && node.data.definitionDigest !== definition.definition_digest) return false;
  if (!compatibleExecution(node, experiment, definition)) return false;
  const output = experiment.output;
  if (!output?.title || !["image", "video", "audio", "json", "text"].includes(output.kind)) return false;
  const type = definition.artifact_contract.primary_type.toLowerCase();
  if (["image", "video", "audio", "text"].includes(type) && type !== output.kind) return false;
  if (output.kind === "text" && !output.text?.trim()) return false;
  if (output.kind === "json") return !!(output.text || output.url);
  return output.kind === "text" || !!(output.url || output.images?.some((image) => image.url));
}
