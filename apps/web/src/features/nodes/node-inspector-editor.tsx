import { NativeSelect } from "@/components/ui/native-select";
import { ConnectedPromptPreview, ProviderModelFields, renderCustomEditor, SchemaSettings, type NodeCustomEditorProps } from "./custom-editors/registry";
import { LEGACY_CONFIG_DATA_FIELDS } from "./legacy-canvas-loader";
import { materializedConfig } from "./canvas-document-adapter";
import { API_BASE, type CharacterRecord, type NodeDefinitionRecord } from "@/lib/api";
import type { StudioFlowNode } from "@/lib/canvas-model";
import { useFieldBinding } from "./inspector-field";
import { inputThumbnail } from "./inspector-values";
import { InputThumbnail } from "./input-thumbnail";

interface NodeInspectorEditorProps extends Omit<NodeCustomEditorProps, "definition"> {
  definition?: NodeDefinitionRecord;
  characters: CharacterRecord[];
  selectCharacter: (id: string, value: string) => void;
  editText: (id: string, value: string) => void;
}

function AssetSummary({ editor }: { editor: NodeCustomEditorProps }) {
  const { data } = editor.node;
  const typeBinding = useFieldBinding("artifact_type");
  const filename = data.preview || data.output?.title;
  const type = data.outputType;
  const media = inputThumbnail(type, data, API_BASE);
  const typeLabel = type === "Image" ? "이미지" : type === "Video" ? "영상" : type === "Audio" ? "오디오" : type === "Model3D" ? "3D 모델" : type;
  const file = data.config?.artifact_id ? <div className="inspector-file">
    {media && <InputThumbnail key={media.url} media={media} />}
    <span>{filename || "연결된 파일"}{!typeBinding && <small data-setting="artifact_type">{typeLabel}</small>}</span>
  </div> : <small>캔버스 카드에서 파일을 선택하세요.</small>;
  return <SchemaSettings editor={editor} hiddenFields={typeBinding ? [] : ["artifact_type"]}
    labels={{ artifact_id: "파일", artifact_type: "파일 유형" }}
    controls={{ artifact_id: file, artifact_type: <output>{typeLabel}</output> }} />;
}

function SourceEditor({ editor, characters, selectCharacter, editText }: {
  editor: NodeCustomEditorProps;
} & Pick<NodeInspectorEditorProps, "characters" | "selectCharacter" | "editText">) {
  const { node, definition } = editor;
  const fields = definition.config_schema.properties;
  if (fields.artifact_id) return <AssetSummary editor={editor} />;
  const selected = node.data.configText ?? "";
  const picker = <NativeSelect aria-label="캐릭터" value={selected} onChange={(event) => selectCharacter(node.id, event.target.value)}>
    <option value="">선택하세요</option>
    {selected && !characters.some((item) => item.id === selected) && <option value={selected}>{node.data.preview ?? selected}</option>}
    {characters.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
  </NativeSelect>;
  return <SchemaSettings editor={editor} controls={{ character_id: picker }}
    onChange={fields.text ? (config) => editText(node.id, String(config.text ?? "")) : (config) => editor.onChange({ config })} />;
}

export function NodeInspectorEditor(props: NodeInspectorEditorProps) {
  const { node, definition } = props;
  if (!definition) return <p className="inspector-hint">{node.data.icon === "upload"
    ? "캔버스 카드에서 파일을 올리거나 주소를 입력하세요."
    : `${node.data.key}@${node.data.contractVersion ?? 1} 정의를 불러올 수 없어 읽기 전용으로 표시합니다. 저장된 내용은 상세 창의 Raw data에서 확인하세요.`}</p>;

  // Legacy manifests still serialize some fields from the canvas card. Keep
  // both projections aligned until the legacy write adapter is retired.
  const config = materializedConfig(node, definition);
  const onChange = (patch: Partial<StudioFlowNode["data"]>) => {
    if (patch.config) {
      const mirrors = Object.fromEntries(Object.entries(LEGACY_CONFIG_DATA_FIELDS)
        .filter(([key]) => key in definition.config_schema.properties && patch.config?.[key] !== config[key])
        .map(([key, alias]) => [alias, patch.config?.[key]]));
      props.onChange({ ...mirrors, ...patch });
    } else props.onChange(patch);
  };
  const model = typeof config.model_alias === "string" ? config.model_alias : node.data.model;
  const editor = { ...props, node: { ...node, data: { ...node.data, config, model } }, definition, onChange };
  if (definition.execution.kind === "source") return <SourceEditor editor={editor} {...props} />;
  const custom = renderCustomEditor(definition, editor);
  if (custom) return custom;
  const provider = definition.execution.kind === "provider";
  const composite = definition.execution.kind === "composite" && definition.execution.model_families.length > 0;
  return <>
    {(provider || composite) && <ProviderModelFields {...editor} />}
    {provider && <ConnectedPromptPreview {...editor} />}
    <SchemaSettings editor={editor} hiddenFields={provider || composite ? ["model_alias"] : []} />
  </>;
}
