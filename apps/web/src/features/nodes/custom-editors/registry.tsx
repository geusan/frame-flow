import { useState, type ReactNode } from "react";
import type { Edge } from "@xyflow/react";
import { ChevronRight } from "lucide-react";

import { GenericNodeInspector } from "../generic-inspector";
import { FieldShell } from "../inspector-field";
import { videoUsage } from "../inspector-values";
import { NativeSelect } from "@/components/ui/native-select";
import { CaptionLayoutEditor } from "@/features/workflows/components/caption-layout-editor";
import type { RichCaptionDocument } from "@/features/workflows/rich-caption";
import { HolisticMotionPreview } from "@/features/workflows/components/holistic-motion-preview";
import { inputPortMatches, type CanvasOutput, type StudioFlowNode } from "@/lib/canvas-model";
import { API_BASE, type ArtifactListItem, type ModelRecord, type NodeDefinitionRecord, type ProjectSkillRecord } from "@/lib/api";
import { maximizePlaybackVolume } from "@/lib/media";
import { modelOptionsForDefinition, modelSelectionError, providerForModelAlias, providerOptionsForDefinition } from "@/features/nodes/model-options";
import { FrameLayoutEditor, ImageMotionEditor, SubtitleRegionEditor } from "@/features/nodes/custom-editors/sro-video-editors";

export interface NodeCustomEditorProps {
  node: StudioFlowNode;
  definition: NodeDefinitionRecord;
  nodes: StudioFlowNode[];
  edges: Edge[];
  models: ModelRecord[];
  assets: ArtifactListItem[];
  projectSkills: ProjectSkillRecord[];
  onChange: (patch: Partial<StudioFlowNode["data"]>) => void;
  onOpenCandidate: () => void;
}

function configValue<T>(node: StudioFlowNode, key: string, legacyValue: T | undefined, fallback: T): T {
  return (node.data.config?.[key] ?? legacyValue ?? fallback) as T;
}

function updateConfig(
  props: NodeCustomEditorProps,
  key: string,
  value: string | number | boolean,
  legacyPatch: Partial<StudioFlowNode["data"]> = {},
) {
  props.onChange({
    ...legacyPatch,
    config: { ...(props.node.data.config ?? {}), [key]: value },
  });
}

function promptOutputText(node: StudioFlowNode | undefined): string {
  if (!node) return "";
  if (node.data.output?.kind === "text" && node.data.output.text?.trim()) return node.data.output.text.trim();
  return node.data.configText?.trim() ?? "";
}

export function ConnectedPromptPreview({ node, definition, nodes, edges }: Pick<NodeCustomEditorProps, "node" | "definition" | "nodes" | "edges">) {
  const promptPort = definition.ports.inputs.find((port) => port.type === "prompt.text.v1");
  if (!promptPort) return null;
  const promptIndex = definition.ports.inputs.indexOf(promptPort);
  const promptEdge = promptIndex < 0 ? undefined : edges.find((edge) => edge.target === node.id && inputPortMatches(node, edge.targetHandle, promptIndex));
  const prompt = promptOutputText(nodes.find((candidate) => candidate.id === promptEdge?.source));
  if (!prompt) return null;
  return <details className="inspector-group"><summary>연결한 프롬프트</summary>
    <p className="separator-sample">{prompt}</p>
  </details>;
}

export function ProviderModelFields({ node, definition, models, onChange }: Pick<NodeCustomEditorProps, "node" | "definition" | "models" | "onChange">) {
  const compatibleModels = modelOptionsForDefinition(definition, models);
  const error = modelSelectionError(node.data, models);
  if (!compatibleModels.length && !error && !definition.execution.model_families.length) return null;
  const providers = providerOptionsForDefinition(definition, models);
  const modelProvider = compatibleModels.find((option) => option.value === node.data.model)?.provider;
  const inferredProvider = modelProvider ?? node.data.provider ?? providerForModelAlias(node.data.model) ?? providers[0]?.value ?? definition.execution.provider;
  const provider = providers.some((option) => option.value === inferredProvider) ? inferredProvider : providers[0]?.value ?? inferredProvider;
  const providerModels = compatibleModels.filter((option) => option.provider === provider);
  const model = providerModels.find((option) => option.value === node.data.model || option.value === `google.${node.data.model}`)?.value ?? "";
  const updateModel = (nextProvider: string, nextModel: string | undefined) => {
    if (!nextModel || !compatibleModels.some(option => option.value === nextModel && option.provider === nextProvider)) return;
    const configPatch = definition.config_schema.properties.model_alias
      ? { config: { ...(node.data.config ?? {}), model_alias: nextModel } }
      : {};
    onChange({ provider: nextProvider, model: nextModel, ...configPatch });
  };

  return <div className="provider-model-selectors">
    {providers.length > 1 && <label><span>공급사</span><NativeSelect value={provider} onChange={(event) => { const nextProvider = event.target.value; updateModel(nextProvider, compatibleModels.find((option) => option.provider === nextProvider)?.value); }}>{providers.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</NativeSelect></label>}
    <FieldShell name="model_alias" label="모델" error={error} field={definition.config_schema.properties.model_alias ?? { type: "string" }}>
      <NativeSelect aria-label="모델" value={model} disabled={!providerModels.length} onChange={(event) => updateModel(provider, event.target.value)}>
        {!model && <option value="" disabled>{providerModels.length ? "모델 선택…" : "사용 가능한 모델 없음"}</option>}
        {providerModels.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
      </NativeSelect>
      {!model && !error && node.data.model && <small>저장된 모델 · {node.data.model}</small>}
    </FieldShell>
  </div>;
}

export function SchemaSettings({ editor, ...options }: { editor: NodeCustomEditorProps } & Partial<Parameters<typeof GenericNodeInspector>[0]>) {
  const { node, definition, onChange } = editor;
  return <GenericNodeInspector definition={definition} value={node.data.config ?? {}} model={node.data.model}
    onChange={(config) => onChange({ config })} {...options} />;
}

function ProviderGenerationEditor(props: NodeCustomEditorProps) {
  const { node, definition, projectSkills } = props;
  const skill = String(node.data.config?.skill_id ?? node.data.skillId ?? "");
  const selected = projectSkills.find((item) => item.id === skill);
  return <>
    <ProviderModelFields {...props} />
    <ConnectedPromptPreview {...props} />
    <SchemaSettings editor={props} hiddenFields={["model_alias"]} controls={{
      skill_id: <>
        <NativeSelect aria-label="Project skill" value={skill} onChange={(event) => updateConfig(props, "skill_id", event.target.value, { skillId: event.target.value })}>
          {!selected && <option value={skill}>{skill || definition.config_schema.properties.skill_id?.title}</option>}
          {projectSkills.map((item) => <option value={item.id} key={item.id}>{item.display_name}</option>)}
        </NativeSelect><small>{selected?.description}</small>
      </>,
    }} />
  </>;
}

function VideoEditor(props: NodeCustomEditorProps) {
  const { node, nodes, edges, assets } = props;
  const [media, setMedia] = useState<Record<string, { seconds: number; width: number; height: number }>>({});
  const clips = edges.filter((edge) => edge.target === node.id && inputPortMatches(node, edge.targetHandle, 0)).map((edge) => {
    const source = nodes.find((item) => item.id === edge.source);
    const artifact = assets.find((item) => item.id === source?.data.outputArtifactIds?.[0]);
    const url = source?.data.status === "SUCCEEDED" ? source.data.output?.url ?? artifact?.url : undefined;
    return { url, title: artifact?.filename ?? source?.data.preview ?? source?.data.label ?? edge.source, seconds: url ? media[url]?.seconds ?? (artifact?.duration_ms || 0) / 1000 : undefined };
  });
  const limit = Number(node.data.config?.target_duration_seconds);
  const used = videoUsage(clips.map((clip) => clip.seconds), limit);
  const first = clips[0]?.url ? media[clips[0].url] : undefined;
  const ratio = node.data.config?.aspect_ratio;
  const resolution = node.data.config?.resolution;
  const edge = resolution === "2K" ? 1440 : resolution === "4K" ? 2160 : parseInt(String(resolution));
  const even = (n: number) => Math.floor(Math.round(n) / 2) * 2;
  const long = edge ? even(edge * 16 / 9) : first ? Math.max(first.width, first.height) : 0;
  const short = edge || even(long * 9 / 16);
  const size = ratio === "source" && !edge && first ? [first.width, first.height] : ratio === "1:1" ? [edge || long, edge || long] : ratio === "16:9" ? [long, short] : [short, long];
  return <>
    {clips.map(({ url }, index) => url && !media[url] && <video hidden muted key={`${url}-${index}`} src={url} preload="metadata" onLoadedMetadata={(event) => {
      const { duration: seconds, videoWidth: width, videoHeight: height } = event.currentTarget;
      setMedia((previous) => ({ ...previous, [url]: { seconds, width, height } }));
    }} />)}
    {clips.length > 0 && <p className="inspector-hint">{used === undefined ? "연결 순서대로 최대 길이까지 사용합니다." :
      `${used}개 사용 예정`}{used !== undefined && used < clips.length && ` · 제외 ${clips.slice(used).map((item, index) => `${used + index + 1}번 ${item.title}`).join(", ")}`}</p>}
    <SchemaSettings editor={props} primary={["target_duration_seconds", "transition", "aspect_ratio", "resolution"]}
      labels={{ target_duration_seconds: "최대 길이", transition: "전환 효과" }}
      presets={{ target_duration_seconds: [15, 30, 45, 60] }}
      reasons={{ transition: used === 1 ? "클립 하나만 사용해 전환이 적용되지 않습니다." : undefined }} />
    <small className="inspector-hint">{long > 0 && `${size.join(" × ")} px · `}{ratio === "source" && !!edge && "원본 비율을 유지하려면 해상도도 source로 설정하세요. "}원본 길이와 전환 구간에 따라 결과가 더 짧을 수 있습니다.</small>
  </>;
}

function CaptionLayoutCustomEditor(props: NodeCustomEditorProps) {
  const { node, nodes, edges } = props;
  const connected = nodes.filter((candidate) => edges.some((edge) => edge.source === candidate.id && edge.target === node.id));
  const video = connected.find((candidate) => candidate.data.outputType === "Video");
  const subtitle = connected.find((candidate) => candidate.data.outputType === "Subtitle");
  return <div className="caption-layout-settings" data-setting={props.definition.config_schema.properties.caption_document ? "caption_document" : undefined}>
    {video?.data.output?.url && <small>영상 위 자막을 드래그해 위치를 조정하세요.</small>}
    <CaptionLayoutEditor key={subtitle?.data.output?.text ?? "empty"}
      videoUrl={video?.data.output?.kind === "video" ? video.data.output.url : undefined}
      videoMimeType={video?.data.output?.mimeType}
      subtitleText={subtitle?.data.output?.text}
      richText={props.definition.contract_version >= 2}
      captionDocument={configValue<RichCaptionDocument | undefined>(node, "caption_document", undefined, undefined)}
      value={{
        x: configValue(node, "caption_x", node.data.captionX, 0.5),
        y: configValue(node, "caption_y", node.data.captionY, 0.82),
        align: configValue(node, "caption_align", node.data.captionAlign, "center"),
        fontSize: configValue(node, "caption_font_size", node.data.captionFontSize, 54),
      }}
      onChange={(layout, document) => props.onChange({
        captionX: layout.x,
        captionY: layout.y,
        captionAlign: layout.align,
        captionFontSize: layout.fontSize,
        config: { ...(node.data.config ?? {}), caption_x: layout.x, caption_y: layout.y, caption_align: layout.align, caption_font_size: layout.fontSize, ...(document ? { caption_document: document } : {}) },
      })}
      onCaptionDocumentChange={(captionDocument) => props.onChange({
        config: { ...(node.data.config ?? {}), caption_document: captionDocument },
      })}
    />
  </div>;
}

function SubtitleDesignCustomEditor(props: NodeCustomEditorProps) {
  const { node, nodes, edges } = props;
  const subtitle = nodes.find((candidate) => edges.some((edge) => edge.source === candidate.id && edge.target === node.id) && candidate.data.outputType === "Subtitle");
  const captionDocument = configValue<RichCaptionDocument | undefined>(node, "caption_document", undefined, undefined);
  return <div className="caption-layout-settings subtitle-design-settings" data-setting="caption_document">
    <small>시간을 유지하면서 자막 내용과 글자 스타일을 편집합니다.</small>
    <CaptionLayoutEditor key={subtitle?.data.output?.text ?? "empty"}
      subtitleText={subtitle?.data.output?.text}
      richText
      layoutControls={false}
      captionDocument={captionDocument}
      value={{ x: 0.5, y: 0.82, align: "center", fontSize: Number(captionDocument?.default_style.font_size ?? 54) }}
      onChange={() => undefined}
      onCaptionDocumentChange={(document) => props.onChange({
        config: { ...(node.data.config ?? {}), caption_document: document },
      })}
    />
  </div>;
}

function VideoTranslateEditor(props: NodeCustomEditorProps) {
  return <SchemaSettings editor={props} />;
}

interface ReferenceAnalysisManifest {
  schema_version: "reference.decomposition.v1";
  source: { duration_ms: number; has_audio: boolean };
  speech: { language_code?: string; text: string; segments: Array<{ start_ms: number; end_ms: number; text: string }> };
  audio: { music_intervals: Array<{ start_ms: number; end_ms: number; label: string }>; sound_effects: Array<{ start_ms: number; end_ms: number; label: string }>; separation: { status: string } };
  visual: { shots: Array<{ index: number; start_ms: number; end_ms: number; transition_in: string }>; actions: Array<{ start_ms: number; end_ms: number; label: string }>; text_tracks: Array<{ start_ms: number; end_ms: number; text: string; kind: string; movement: string }> };
  artifacts: Record<string, string>;
  quality: { completeness: "complete" | "partial"; warnings: string[] };
}

function referenceAnalysisFromOutput(output?: CanvasOutput): ReferenceAnalysisManifest | null {
  if (output?.kind !== "json" || !output.text) return null;
  try {
    const parsed = JSON.parse(output.text) as Partial<ReferenceAnalysisManifest>;
    return parsed.schema_version === "reference.decomposition.v1" ? parsed as ReferenceAnalysisManifest : null;
  } catch {
    return null;
  }
}

function analysisTime(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${Math.floor(totalSeconds / 60)}:${(totalSeconds % 60).toString().padStart(2, "0")}`;
}

function ReferenceAnalysisResult({ analysis }: { analysis: ReferenceAnalysisManifest }) {
  const lanes = [
    { label: "Speech", events: analysis.speech.segments.map((event) => ({ ...event, label: event.text })) },
    { label: "Shots", events: analysis.visual.shots.map((event) => ({ ...event, label: `Shot ${event.index + 1} · ${event.transition_in}` })) },
    { label: "Actions", events: analysis.visual.actions },
    { label: "Captions", events: analysis.visual.text_tracks.map((event) => ({ ...event, label: event.text })) },
    { label: "Music", events: analysis.audio.music_intervals },
    { label: "SFX", events: analysis.audio.sound_effects },
  ];
  const stems = [["audio_mix", "Original mix"], ["vocals", "Vocals"], ["accompaniment", "Accompaniment"]] as const;
  return <div className="reference-analysis-inspector">
    <div className="reference-analysis-result-head"><span><small>Analysis result</small><strong>{analysis.quality.completeness === "complete" ? "Complete" : "Partial"}</strong></span><b>{analysisTime(analysis.source.duration_ms)}</b></div>
    <div className="reference-analysis-counts"><span><b>{analysis.speech.segments.length.toLocaleString("ko-KR")}</b><small>Speech</small></span><span><b>{analysis.visual.shots.length.toLocaleString("ko-KR")}</b><small>Shots</small></span><span><b>{analysis.visual.actions.length.toLocaleString("ko-KR")}</b><small>Actions</small></span><span><b>{analysis.visual.text_tracks.length.toLocaleString("ko-KR")}</b><small>Text</small></span><span><b>{analysis.audio.music_intervals.length.toLocaleString("ko-KR")}</b><small>Music</small></span><span><b>{analysis.audio.sound_effects.length.toLocaleString("ko-KR")}</b><small>SFX</small></span></div>
    <div className="reference-analysis-timeline">{lanes.map((lane) => <div className="reference-analysis-lane" key={lane.label}><strong>{lane.label}</strong><span>{lane.events.length ? lane.events.slice(0, 4).map((event, index) => <i key={`${event.start_ms}-${index}`} title={event.label}>{analysisTime(event.start_ms)} {event.label}</i>) : <em>None</em>}</span></div>)}</div>
    {stems.some(([key]) => analysis.artifacts[key]) && <div className="reference-analysis-stems"><strong>Audio stems</strong>{stems.map(([key, label]) => analysis.artifacts[key] && <label key={key}><span>{label}</span><audio controls preload="none" src={`${API_BASE}/artifacts/${analysis.artifacts[key]}/content`} onPlay={(event) => maximizePlaybackVolume(event.currentTarget)} /></label>)}</div>}
    {!!analysis.quality.warnings.length && <div className="reference-analysis-warnings">{analysis.quality.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div>}
  </div>;
}

function ReferenceAnalysisEditor(props: NodeCustomEditorProps) {
  const { node } = props;
  const analysis = referenceAnalysisFromOutput(node.data.output);
  return <div className="reference-analysis-settings">
    <SchemaSettings editor={props} />
    {analysis && <ReferenceAnalysisResult analysis={analysis} />}
  </div>;
}

function MotionExtractorEditor(props: NodeCustomEditorProps) {
  const { node, nodes, edges } = props;
  const video = nodes.find((candidate) => candidate.data.outputType === "Video" && edges.some((edge) => edge.source === candidate.id && edge.target === node.id));
  const sampleFps = configValue(node, "motion_sample_fps", node.data.motionSampleFps, 12);
  const minConfidence = configValue(node, "motion_min_confidence", node.data.motionMinConfidence, 0.5);
  return <div className="motion-extractor-settings">
    <SchemaSettings editor={props} />
    <HolisticMotionPreview videoUrl={video?.data.output?.url} sampleFps={Math.min(12, sampleFps)} minConfidence={minConfidence} />
  </div>;
}

function CandidateEditor({ onOpenCandidate }: NodeCustomEditorProps) {
  return <button className="candidate-preview-button" type="button" onClick={onOpenCandidate}><span className="candidate-stack"><i /><i /><i /></span><span><strong>Open candidate grid</strong><small>Compare connected video outputs</small></span><ChevronRight size={16} /></button>;
}

const customEditorRegistry: Record<string, (props: NodeCustomEditorProps) => ReactNode> = {
  "caption-document": (props) => <><CaptionLayoutCustomEditor {...props} /><SchemaSettings editor={props} precision hiddenFields={["caption_document"]} /></>,
  "provider-generation": (props) => <ProviderGenerationEditor {...props} />,
  "video-edit": (props) => <VideoEditor {...props} />,
  "caption-layout": (props) => <><CaptionLayoutCustomEditor {...props} /><SchemaSettings editor={props} precision hiddenFields={["caption_document"]} /></>,
  "video-translate": (props) => <VideoTranslateEditor {...props} />,
  "reference-analysis": (props) => <ReferenceAnalysisEditor {...props} />,
  "motion-extractor": (props) => <MotionExtractorEditor {...props} />,
  "candidate-selection": (props) => <CandidateEditor {...props} />,
  "frame-layout": (props) => <><FrameLayoutEditor {...props} /><SchemaSettings editor={props} precision hiddenFields={["caption_document"]} /></>,
  "image-motion": (props) => <><ImageMotionEditor {...props} /><SchemaSettings editor={props} precision hiddenFields={["caption_document"]} /></>,
  "subtitle-layout": (props) => <><SubtitleRegionEditor {...props} /><SchemaSettings editor={props} precision hiddenFields={["caption_document"]} /></>,
  "subtitle-design": (props) => <SubtitleDesignCustomEditor {...props} />,
};

// Existing immutable contracts declare editor.kind=legacy. This exact-version
// adapter preserves their digests while new contracts can declare a custom ref
// directly in the Manifest.
const legacyEditorRefAdapter: Record<string, string> = {
  "image.generate@1": "provider-generation",
  "lora.image.generate@1": "provider-generation",
  "character.generate@1": "provider-generation",
  "video.generate@1": "provider-generation",
  "tts.generate@1": "provider-generation",
  "llm.assistant@1": "provider-generation",
  "llm.assistant@2": "provider-generation",
  "skill.execute@1": "provider-generation",
  "skill.execute@2": "provider-generation",
  "script.generate@1": "provider-generation",
  "script.generate@2": "provider-generation",
  "video.edit@1": "video-edit",
  "timeline.compose@1": "caption-layout",
  "video.translate@1": "video-translate",
  "reference.decompose@1": "reference-analysis",
  "motion.extract@1": "motion-extractor",
  "candidate.select@1": "candidate-selection",
};

export function renderCustomEditor(definition: NodeDefinitionRecord, props: NodeCustomEditorProps): ReactNode | undefined {
  const ref = definition.editor.kind === "custom"
    ? definition.editor.ref
    : legacyEditorRefAdapter[`${definition.type_key}@${definition.contract_version}`];
  return ref ? customEditorRegistry[ref]?.(props) : undefined;
}
