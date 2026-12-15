import { createContext, useContext, useLayoutEffect, useId, useState, type ReactNode } from "react";
import { Ellipsis, Link2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { WorkflowDraftContract } from "@/lib/api";
import { acceptsInput, displayNumber, displayValue, fieldError, formatDuration, numericValue, unitFor, type FieldSchema } from "./inspector-values";

export const InspectorContext = createContext<{
  nodeId: string;
  contract?: WorkflowDraftContract;
  expose: (name: string, field: FieldSchema, reuseKey?: string) => void;
  manage: () => void;
  report: (id: string, error?: string) => void;
} | null>(null);

export function useFieldBinding(name: string) {
  const context = useContext(InspectorContext);
  return context?.contract?.bindings.find(({ target }) => target.node_id === context.nodeId && target.path === `/config/${name}`)?.value;
}

export function FieldShell({ name, field, children, label, reason, error }: {
  name: string; field: FieldSchema; children?: ReactNode; label?: string; reason?: string; error?: string;
}) {
  const context = useContext(InspectorContext);
  const binding = useFieldBinding(name);
  const input = binding?.kind === "input" ? context?.contract?.inputs.find((item) => item.key === binding.key) : undefined;
  const title = label ?? field.title ?? name.replaceAll("_", " ");
  const eligible = field["x-workflow-input"]?.enabled && context?.contract;
  return <div className="inspector-field" data-setting={name}>
    <div className="inspector-field-label"><span>{title}</span>
      {eligible && !binding && !reason && <DropdownMenu>
        <DropdownMenuTrigger asChild><button type="button" title="실행 입력 설정" aria-label={`${title} 실행 입력 설정`}><Ellipsis size={16} /></button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={!!error} onSelect={() => context.expose(name, field)}>실행 시 입력으로 사용</DropdownMenuItem>
          {context.contract?.inputs.filter((item) => acceptsInput(field, item)).map((item) =>
            <DropdownMenuItem key={item.key} onSelect={() => context.expose(name, field, item.key)}>기존 입력 연결 · {item.label} ({item.key})</DropdownMenuItem>)}
          <DropdownMenuItem onSelect={context.manage}>전체 입력 관리</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </div>
    {reason ? <small>{reason}</small> : children}
    {error && <small role="alert">{error}</small>}
    {binding && <button className="field-binding" type="button" onClick={context?.manage}>
      <Link2 size={12} /><span>{binding.kind === "template" ? `템플릿 · ${binding.input_keys.join(", ") || "키 없음"}`
        : input ? `${input.required ? "실행 시 필수" : `실행 기본값 ${displayValue(name, input.default)}`} · ${input.key}` : "입력 연결 확인"}</span>관리
    </button>}
    {!reason && field.description && <small>{field.description}</small>}
  </div>;
}

function useValidation(error?: string) {
  const id = useId();
  const report = useContext(InspectorContext)?.report;
  useLayoutEffect(() => {
    if (!error || !report) return;
    report(id, error);
    return () => report(id);
  }, [report, id, error]);
  return id;
}

export function NumberField({ name, field, value, optional, onChange, label, presets }: {
  name: string; field: FieldSchema; value: unknown; optional?: boolean; label: string;
  onChange: (next: number | undefined) => void; presets?: number[];
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const raw = draft ?? String(value ?? "");
  const parsed = numericValue(raw, field, optional);
  const error = typeof parsed === "string" ? parsed : undefined;
  const errorId = useValidation(error);
  const unit = unitFor(name);
  const invalid = !!error;
  const commit = () => {
    if (typeof parsed === "string") return;
    if (parsed !== value) onChange(parsed);
    setDraft(null);
  };
  return <>
    <div className="inspector-number">
      <Input aria-label={label} inputMode={field.type === "integer" && (field.minimum ?? -1) >= 0 ? "numeric" : "decimal"}
        aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined}
        placeholder={optional ? "미지정" : undefined}
        value={draft === null && typeof value === "number" ? displayNumber(name, value) : raw}
        onFocus={(event) => {
          // Preserve a replace-all selection when the grouped display loses its commas.
          const input = event.currentTarget;
          if (input.value !== raw) {
            input.value = raw;
            input.select();
          }
          setDraft(raw);
        }} onChange={(event) => setDraft(event.target.value)}
        onBlur={commit} onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") { event.stopPropagation(); setDraft(null); }
        }} />
      {unit && <span>{unit}</span>}
    </div>
    {error && <small role="alert" id={errorId}>{error}</small>}
    {presets && <div className="inspector-presets">{presets.map((number) => <button key={number} type="button"
      aria-pressed={number === value} onClick={() => { setDraft(null); onChange(number); }}>{displayValue(name, number)}</button>)}</div>}
    {name === "timeout_seconds" && typeof parsed === "number" && parsed >= 60 && <small>{formatDuration(parsed * 1000)}</small>}
    {/_ratio$|_progress$|coverage$/.test(name) && typeof parsed === "number" && field.maximum === 1 && <small>{Math.round(parsed * 10000) / 100}%</small>}
  </>;
}

const separators = [["\n\n", "빈 줄 하나"], ["\n", "줄바꿈"], [" ", "공백"], ["", "바로 이어 붙이기"]];
export function StringField({ name, field, value, onChange, label, model }: {
  model?: string;
  name: string; field: FieldSchema; value: string; label: string; onChange: (value: string) => void;
}) {
  const [buffer, setBuffer] = useState<string | null>(null);
  const raw = buffer ?? value;
  const error = fieldError(field, raw, false);
  const id = useValidation(error);
  const suggestVoice = name === "voice_name" && model?.startsWith("google.");
  const suggest = suggestVoice || /^(source_language|target_language|language)$/.test(name);
  const multiline = (field.maxLength ?? 0) >= 1000 || /prompt|instructions|separator|_json$/.test(name) || raw.includes("\n");
  const update = (text: string) => {
    if (fieldError(field, text, false)) { setBuffer(text); return; }
    setBuffer(null);
    if (text !== value) onChange(text);
  };
  const shared = {
    "aria-label": label, "aria-invalid": !!error, "aria-describedby": error ? id : undefined, value: raw,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(event.target.value),
    onKeyDown: (event: React.KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); setBuffer(null); } },
  };
  return <>
    {name === "separator" && <NativeSelect aria-label="구분자 프리셋" value={separators.find(([item]) => item === raw)?.[0] ?? "custom"}
      onChange={(event) => update(event.target.value)}><option disabled value="custom">직접 입력</option>
      {separators.map(([item, text]) => <option key={item} value={item}>{text}</option>)}</NativeSelect>}
    {multiline ? <Textarea {...shared} rows={name === "separator" ? 2 : 4} /> :
      <div className="inspector-string">{name.endsWith("color") && /^#[\da-f]{6}$/i.test(raw) &&
        <input type="color" aria-label={`${label} 색상`} value={raw} onChange={(event) => update(event.target.value)} />}
        <Input {...shared} list={suggest ? id + "-options" : undefined}
          placeholder={name === "source_language" ? "auto · 자동 감지" : undefined} /></div>}
    {suggest && <datalist id={id + "-options"}>
      {(name === "voice_name" ? ["Kore", "Aoede", "Charon", "Puck"] : [...(name === "source_language" ? ["auto"] : []), "ko-KR", "en-US", "ja-JP", "zh-CN", "es-ES"]).map((item) => <option key={item} value={item} />)}
    </datalist>}
    {name === "separator" && <small className="separator-sample">{`첫 문장${raw}두 번째 문장`}</small>}
    {multiline && field.maxLength && <small>{Array.from(raw).length.toLocaleString("ko-KR")} / {field.maxLength.toLocaleString("ko-KR")}자</small>}
    {error && <small role="alert" id={id}>{error}</small>}
  </>;
}
