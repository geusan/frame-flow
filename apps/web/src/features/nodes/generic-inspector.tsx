import { useContext, type ReactNode } from "react";
import type { NodeDefinitionRecord } from "@/lib/api";
import { NativeSelect } from "@/components/ui/native-select";
import { FieldShell, InspectorContext, NumberField, StringField } from "./inspector-field";
import { characterCount, displayNumber, displayValue, fieldError, inactiveReason, isCanvasPromptField, unitFor } from "./inspector-values";
import { TrackFields } from "./track-fields";

type Options = {
  definition: NodeDefinitionRecord;
  value: Record<string, unknown>;
  onChange: (value: Record<string, unknown>) => void;
  hiddenFields?: string[];
  model?: string;
  controls?: Record<string, ReactNode>;
  labels?: Record<string, string>;
  reasons?: Record<string, string | undefined>;
  primary?: string[];
  presets?: Record<string, number[]>;
  precision?: boolean;
};

const advanced = /^(seed|timeout_seconds|renderer_revision|skill_version|skill_sha256|character_lora_artifact_id|motion_max_width|bone_map_json)$/;
const technical = /^(renderer_revision|skill_version|skill_sha256|character_lora_artifact_id)$/;
const tracks = /^(text_overrides|timing_overrides|accent_track_ids|boxed_track_ids|callout_target_ids|extra_tracks)$/;
const optionLabels: Record<string, string> = {
  hard_cut: "하드 컷", crossfade: "크로스페이드", dip_to_black: "검은 화면으로 전환", source: "원본",
  detailed: "상세", standard: "표준", linear: "직선", cubic_bezier: "베지어 곡선",
  custom: "사용자 지정", auto: "자동", cover: "채우기", contain: "맞추기",
};
const commonLabels: Record<string, string> = {
  face_limit: "최대 면 수", texture: "텍스처 생성", pbr: "PBR 재질", texture_quality: "텍스처 품질", export_uv: "UV 내보내기",
  steps: "학습 횟수", learning_rate: "학습률", output_fps: "출력 프레임률", fps: "프레임률", text: "프롬프트",
  temperature: "생성 온도", trigger_word: "트리거 단어", start_ms: "시작 시점", end_ms: "종료 시점",
  aspect_ratio: "화면 비율", resolution: "해상도", voice_name: "음성", language: "언어", source_language: "음성 언어", target_language: "번역 언어",
  style_prompt: "읽기 스타일", timeout_seconds: "시간 제한", output_count: "출력 개수", quality: "품질", seed: "시드",
  start_seconds: "시작 시점", duration_seconds: "길이", separator: "구분자",
  text_overrides: "자막 보정", timing_overrides: "시간 보정", accent_track_ids: "강조할 트랙", boxed_track_ids: "테두리 트랙",
  callout_anchor_id: "연결선 기준 트랙", callout_target_ids: "연결선 대상 트랙", extra_tracks: "추가 자막", model_alias: "모델",
};

export function GenericNodeInspector({ definition, value, onChange, model, hiddenFields = [], controls, labels, reasons, primary, presets, precision }: Options) {
  const context = useContext(InspectorContext);
  const schema = definition.config_schema;
  const main: ReactNode[] = [];
  const more: ReactNode[] = [];
  const inactive: ReactNode[] = [];
  const changed: string[] = [];
  const linked: string[] = [];
  const names = [...new Set([...(primary ?? []), ...Object.keys(schema.properties)])];
  for (const key of names) {
    const field = schema.properties[key];
    if (!field || hiddenFields.includes(key)) continue;
    const current = value[key] ?? field.default;
    const required = !!schema.required?.includes(key);
    const label = labels?.[key] ?? commonLabels[key] ?? field.title ?? key.replaceAll("_", " ");
    const update = (next: unknown) => {
      const config = { ...value };
      if (next === undefined) delete config[key];
      else config[key] = next;
      onChange(config);
    };
    const error = fieldError(field, current, required);
    const reason = reasons?.[key] ?? inactiveReason(key, value, model ?? String(value.model_alias ?? ""));
    const fixed = field.enum?.length === 1 || technical.test(key);
    const bound = context?.contract?.bindings.some(({ target }) => target.path === `/config/${key}` && target.node_id === context.nodeId);
    const canvasPrompt = isCanvasPromptField(definition, key) ? String(current ?? "") : undefined;
    let control = controls?.[key];
    if (!control && !reason) {
      if (canvasPrompt !== undefined) control = <div className="flex flex-wrap justify-between gap-x-2">
        <small>캔버스 카드에서 편집</small>
        <small>{characterCount(canvasPrompt, field.maxLength)}</small>
      </div>;
      else if (fixed && !error) control = <output>{displayValue(key, current)} · {technical.test(key) ? "기술 정보" : "고정"}</output>;
      else if (field.enum?.length) {
        control = <NativeSelect aria-label={label} value={String(current ?? "")}
          onChange={(event) => update(field.enum?.find((option) => String(option) === event.target.value))}>
          {!field.enum.includes(current as string) && <option disabled value={String(current ?? "")}>{String(current ?? "선택")}</option>}
          {field.enum.map((option) => <option value={String(option)} key={option}>{field["x-enum-labels"]?.[String(option)] ??
            (typeof option === "number" ? [displayNumber(key, option), unitFor(key)].filter(Boolean).join(" ") : optionLabels[option] ?? option)}</option>)}
        </NativeSelect>;
      } else if (field.type === "boolean") {
        control = <NativeSelect aria-label={label} value={String(current)} onChange={(event) => update(event.target.value === "true")}>
          <option value="true">켜짐</option><option value="false">꺼짐</option></NativeSelect>;
      } else if (field.type === "integer" || field.type === "number") {
        control = <NumberField name={key} label={label} field={field} value={current} optional={!required && field.default === undefined} onChange={update} presets={presets?.[key]} />;
      } else if (field.type === "string") {
        control = <StringField name={key} model={model} label={label} field={field} value={String(current ?? "")} onChange={update} />;
      } else if (!error && tracks.test(key)) control = <TrackFields name={key} value={current} update={update} />;
      else control = <output>{displayValue(key, current)} · 상세 창의 Raw data에서 확인</output>;
    }
    const item = <FieldShell key={key} field={field} label={label} name={key} reason={reason} error={error} canvasPrompt={canvasPrompt}>{control}</FieldShell>;
    if (reason) {
      if (bound || error) main.push(item);
      else inactive.push(item);
    } else if (!error && (precision || fixed || advanced.test(key) || (primary ? !primary.includes(key) : main.length >= 6))) {
      if (bound) linked.push(label);
      if (JSON.stringify(current) !== JSON.stringify(field.default)) changed.push(label);
      more.push(item);
    } else main.push(item);
  }
  if (!main.length && !more.length && !inactive.length) return null;
  return <div className="generic-node-settings">
    {main}
    {!!more.length && <details className="inspector-group">
      <summary>{precision ? "수치 조정" : "고급 설정"} · {more.length}
        {linked.length > 0 && <small>입력 {linked.length} · {linked.join(", ")}</small>}
        {changed.length > 0 && <small>변경 {changed.length} · {changed.join(", ")}</small>}
      </summary>{more}
    </details>}
    {!!inactive.length && <details className="inspector-group inactive-settings">
      <summary>현재 적용되지 않는 설정 · {inactive.length}</summary>{inactive}
    </details>}
  </div>;
}
