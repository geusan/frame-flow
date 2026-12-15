import type { NodeDefinitionRecord, WorkflowInputDefinition } from "@/lib/api";
import type { StudioFlowNode } from "@/lib/canvas-model";
import type { PortType } from "@/lib/types";

export type FieldSchema = NodeDefinitionRecord["config_schema"]["properties"][string];
const grouped = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 15 });

export function inputMediaKind(type?: PortType) {
  if (type === "Image" || type === "ImageList") return "image";
  if (type === "Video" || type === "MotionSourceVideo" || type === "VideoClipList") return "video";
}

export type Thumbnail = { kind: "image" | "video" | "poster"; url: string };

export function inputThumbnail(type: PortType | undefined, data: StudioFlowNode["data"] | undefined, apiBase: string): Thumbnail | undefined {
  const kind = inputMediaKind(type);
  if (!data || !kind) return;
  const output = data.output;
  if (output?.kind === kind) {
    const url = output.url || (kind === "image" ? output.images?.[0]?.url : undefined);
    if (url) return { kind: kind === "video" && output.mimeType?.startsWith("image/") ? "poster" : kind, url };
  }
  // Saved sources can be selected before the asset library has hydrated their output.
  const sourceType = data.outputType ?? data.config?.artifact_type;
  if (kind === "image" ? sourceType !== "Image" : sourceType !== "Video" && sourceType !== "MotionSourceVideo") return;
  const id = data.outputArtifactIds?.[0] || data.config?.artifact_id;
  if (typeof id === "string" && id) return { kind, url: `${apiBase}/artifacts/${encodeURIComponent(id)}/content` };
}

export function formatDuration(ms?: number | null) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return "미기록";
  if (ms < 1000) return `${ms} ms`;
  const ticks = Math.round(ms / 10);
  const hours = Math.floor(ticks / 360000);
  const minutes = Math.floor(ticks / 6000) % 60;
  const seconds = (ticks % 6000) / 100;
  if (!hours && !minutes) return `${seconds} s`;
  return [hours && `${grouped.format(hours)}시간`, minutes && `${minutes}분`, seconds && `${seconds}초`].filter(Boolean).join(" ");
}

export function numericValue(raw: string, field: FieldSchema, optional = false): number | undefined | string {
  const text = raw.trim();
  if (!text) return optional ? undefined : "값을 입력하세요.";
  if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return "숫자 형식을 확인하세요.";
  const number = Number(text.replaceAll(",", ""));
  if (!Number.isFinite(number)) return "유효한 숫자를 입력하세요.";
  if (field.type === "integer" && !Number.isSafeInteger(number)) return "정수를 입력하세요.";
  if (field.exclusiveMinimum !== undefined && number <= field.exclusiveMinimum) return `${field.exclusiveMinimum} 초과 값을 입력하세요.`;
  if (field.minimum !== undefined && number < field.minimum) return `${field.minimum} 이상이어야 합니다.`;
  if (field.maximum !== undefined && number > field.maximum) return `${field.maximum} 이하여야 합니다.`;
  return number;
}

export function unitFor(key: string) {
  if (key.endsWith("_seconds")) return "초";
  if (key.endsWith("_ms")) return "ms";
  if (key.endsWith("fps")) return "fps";
  if (key === "face_limit") return "면";
  if (key === "steps") return "회";
  if (key.endsWith("multiplier") || key === "time_scale") return "×";
  if (/^(minimum_|max_|motion_max_)?(width|height)$/.test(key) || key.endsWith("font_size")) return "px";
  return "";
}

export function displayNumber(key: string, value: number) {
  if (/seed|index|_id$|learning_rate/.test(key) || !Number.isSafeInteger(value)) return String(value);
  return grouped.format(value);
}

export function displayValue(key: string, value: unknown) {
  if (value == null || value === "") return "미지정";
  if (typeof value === "boolean") return value ? "켜짐" : "꺼짐";
  if (typeof value === "object") return `${Object.keys(value).length}개`;
  if (typeof value !== "number") return String(value);
  return [displayNumber(key, value), unitFor(key)].filter(Boolean).join(" ");
}

export function isCanvasPromptField(definition: NodeDefinitionRecord, name: string) {
  return definition.execution.kind === "source" && name === "text" &&
    definition.config_schema.properties[name]?.type === "string" &&
    definition.ports.outputs.some((port) => port.type === "prompt.text.v1");
}

export function characterCount(text: string, limit?: number) {
  const count = grouped.format(Array.from(text).length);
  return limit === undefined ? `${count}자` : `${count} / ${grouped.format(limit)}자`;
}

export function inputBindingLabel(name: string, input: WorkflowInputDefinition, canvasPrompt?: string) {
  if (input.required) return `실행 시 필수 · ${input.key}`;
  if (canvasPrompt !== undefined) {
    if (input.default == null) return `실행 기본값 없음 · ${input.key}`;
    return `실행 기본값이 본문과 ${input.default === canvasPrompt ? "같음" : "다름"} · ${input.key}`;
  }
  return `실행 기본값 ${displayValue(name, input.default)} · ${input.key}`;
}

export function fieldError(field: FieldSchema, value: unknown, required: boolean) {
  if (value == null) return required ? "값을 입력하세요." : undefined;
  if (field.enum && !field.enum.some((option) => option === value)) return "허용된 선택지를 확인하세요.";
  if (field.type === "integer" || field.type === "number") {
    const result = numericValue(String(value), field);
    if (typeof result === "string") return result;
    if (typeof value !== "number") return "숫자 타입이 필요합니다.";
  }
  if (field.type === "string") {
    if (typeof value !== "string") return "문자열이 필요합니다.";
    const length = Array.from(value).length;
    if (field.minLength && length < field.minLength) return `${field.minLength}자 이상 입력하세요.`;
    if (field.maxLength && length > field.maxLength) return `${displayNumber("", field.maxLength)}자를 초과했습니다.`;
    if (field.pattern && !new RegExp(field.pattern).test(value)) return "입력 형식을 확인하세요.";
  }
  if (field.type === "boolean" && typeof value !== "boolean") return "켜짐 또는 꺼짐을 선택하세요.";
  if (field.type === "object" && (typeof value !== "object" || Array.isArray(value))) return "저장된 항목의 구조를 확인하세요.";
  if (field.type === "array" && !Array.isArray(value)) return "저장된 목록의 구조를 확인하세요.";
}

export function configError(definition: NodeDefinitionRecord, config: Record<string, unknown>) {
  const schema = definition.config_schema;
  for (const [key, field] of Object.entries(schema.properties)) {
    const error = fieldError(field, config[key] ?? field.default, !!schema.required?.includes(key));
    if (error) return `${field.title ?? key} · ${error}`;
  }
}

export function inactiveReason(key: string, values: Record<string, unknown>, model: string) {
  if (["texture_quality", "pbr"].includes(key) && values.texture === false) return "텍스처가 꺼져 있습니다.";
  if (key === "smart_low_poly" && model.startsWith("tripo.3d.p1")) return "H3.1에서만 적용됩니다.";
  if (["width", "height"].includes(key) && "resolution" in values && values.resolution !== "custom") return "사용자 지정 해상도에서 적용됩니다.";
  if (key === "bone_map_json" && values.rig_profile !== "custom") return "사용자 지정 리그에서 적용됩니다.";
  if (/^motion_(start|end)_/.test(key) && values.motion_preset !== "custom") return "사용자 지정 모션에서 적용됩니다.";
  if (key === "motion_amount" && ["custom", "still"].includes(String(values.motion_preset))) return "기본 이동 효과에서 적용됩니다.";
  if (key.startsWith("control_") && values.path_type === "linear") return "곡선 경로에서 적용됩니다.";
  if (key.startsWith("crop_focus_") && values.media_fit === "contain") return "화면을 채울 때 적용됩니다.";
  if (key === "language" && values.source_language) return "음성 언어 설정이 우선합니다.";
  if (key === "language" && model.startsWith("openai.") && "voice_name" in values) return "이 음성 모델에는 언어 설정을 전달하지 않습니다.";
  if (key === "resolution" && /^(google|openai)\.image\./.test(model) && ("output_count" in values || "shot_count" in values) && !("lora_url" in values)) return "이 모델에는 해상도를 전달하지 않습니다.";
  if (key === "quality" && model.startsWith("google.image.")) return "이 모델에는 품질 설정을 전달하지 않습니다.";
  if (key === "seed" && model.startsWith("openai.") && ("quality" in values || "temperature" in values)) return "이 모델에는 시드를 전달하지 않습니다.";
  if (key === "temperature" && (model.startsWith("openai.") || model.startsWith("xai.")) && !("model_alias" in values)) return "이 모델에는 온도를 전달하지 않습니다.";
}

export function videoUsage(durations: (number | undefined)[], limit: number) {
  let remaining = limit;
  for (let index = 0; index < durations.length; index++) {
    if (remaining <= 0) return index;
    const seconds = durations[index];
    if (!seconds || !Number.isFinite(seconds) || seconds < 0) return durations.length === 1 ? 1 : undefined;
    remaining -= seconds;
  }
  return durations.length;
}

export function acceptsInput(field: FieldSchema, input: WorkflowInputDefinition) {
  const policy = field["x-workflow-input"];
  if (!policy?.enabled || (policy.type !== input.type && !(policy.type === "number" && input.type === "integer"))) return false;
  if (field.enum && input.options?.some((option) => !field.enum?.includes(option))) return false;
  return !fieldError(field, input.default, false);
}
