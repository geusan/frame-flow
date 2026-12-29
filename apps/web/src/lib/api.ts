export const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export interface InspectResult {
  canonical_url: string;
  source_id: string;
  title: string;
  creator: string;
  duration_ms: number;
  width: number;
  height: number;
  has_subtitles: boolean;
  estimated_bytes: number;
  thumbnail_url?: string;
  duplicate_reference_id?: string;
}

export interface ReferenceRecord {
  id: string;
  created_at: string;
  title: string;
  creator: string;
  duration_ms: number;
  rights_basis: "owned" | "licensed" | "creative_commons" | "analysis_only" | "unknown";
  allow_generation_input: boolean;
  status: "analyzed" | "processing" | "ready";
  preview_artifact_id?: string | null;
  analyses?: Array<{ id: string; created_at: string }>;
  metadata: Record<string, unknown>;
  thumbnail_url?: string;
}

export interface FormatRecord {
  id: string;
  created_at: string;
  name: string;
  kind: string;
  parent_ids: string[];
  payload: { core: import("./types").FormatCore; extensions?: Record<string, unknown>; evidence?: import("./types").FormatProfile["evidence"] };
  lineage: Record<string, unknown>;
}

export interface RunRecord {
  id: string;
  created_at: string;
  name: string;
  status: string;
  progress: number;
  estimated_cost_usd: number;
  actual_cost_usd: number;
  budget_limit_usd: number;
  execution_plan: Record<string, unknown>;
  node_runs: Array<{ id: string; node_key: string; status: string; progress: number; cost_usd: number; output_artifact_ids: string[] }>;
}

export interface ModelRecord {
  logical_alias: string;
  exact_model_id: string;
  provider: string;
  provider_key: string;
  enabled: boolean;
  unavailable_reason?: string | null;
  source: string;
  modality: string;
  region: string;
  status: "active" | "disabled";
  configured: boolean;
  configuration: string;
  usage_count: number;
  recorded_cost_usd: number;
  last_used_at?: string;
}

export interface NodePortTypeRegistryRecord {
  schema_version: "port-types.v1";
  types: Array<{
    id: string;
    label: string;
    legacy_type: string;
    compatible_with: string[];
  }>;
}

export interface ProviderSettingField {
  key: string;
  label: string;
  env_var: string;
  value: string;
  secret: boolean;
  required: boolean;
  has_value: boolean;
  placeholder: string;
  help_text: string;
  auth_methods: string[];
  input_kind: "text" | "service_account_json" | "cookies_txt";
}

export interface ProviderAuthMethod {
  key: string;
  label: string;
  description: string;
  kind: "api_key" | "oauth" | "setup_token" | "cloud" | "session";
  external: boolean;
  required_fields: string[];
}

export interface ProviderSetting {
  provider: "openai" | "xai" | "google" | "claude" | "elevenlabs" | "seedance" | "kling" | "minimax" | "fal" | "tripo" | "r2" | "youtube";
  label: string;
  description: string;
  enabled: boolean;
  configured: boolean;
  connection?: {
    ready: boolean;
    state: string;
    message: string;
    account?: string;
    plan?: string;
  };
  auth_method: string;
  auth_methods: ProviderAuthMethod[];
  source: "default" | "environment" | "database";
  created_at: string;
  updated_at: string;
  fields: ProviderSettingField[];
}

export interface RegisteredFont {
  language_support?: FontLanguageSupport | null;
  tags: string[];
  catalog_sources?: Array<{ source: "google" | "noonnu"; name: string; family?: string; id?: number; variant: string }>;
  id: string;
  artifact_id: string;
  profile_version: number;
  supersedes_id?: string;
  created_at: string;
  updated_at: string;
  display_name: string;
  family_name: string;
  subfamily_name: string;
  postscript_name: string;
  weight: number;
  style: "normal" | "italic";
  size_adjust: number;
  baseline_shift: number;
  lifecycle: "ACTIVE" | "RETIRED";
  license_name: string;
  metrics: Record<string, number | null>;
  sha256: string;
  content_type: string;
  size_bytes: number;
  css_family: string;
  url: string;
  google_fonts?: { family: string; variant: string; url: string; license: { copyright?: string; text?: string; url?: string } } | null;
  noonnu?: { id: number; name: string; variant: string; page_url: string; source_url: string; conversion: string; license: { text: string; permissions: Record<string, string> } } | null;
}

export interface FontPageQuery {
  q?: string; tag?: string; language?: string; include_partial?: boolean; include_retired?: boolean;
  offset: number; limit: number;
}
export interface FontPage { items: RegisteredFont[]; total: number; offset: number; limit: number; has_more: boolean }
export interface FontFacets { total: number; active: number; tags: string[]; languages: Record<string, number>; partial_languages: Record<string, number>; unverified: number; revision: string }

export interface FontLanguageSupport {
  revision: string;
  sha256: string;
  status: "ready" | "unavailable";
  supported: string[];
  covered: Record<string, number>;
}

export interface FontLanguage {
  code: string;
  label: string;
  sample: string;
  required_count: number;
}

export interface FontLanguageCatalog {
  revision: string;
  source: string;
  languages: FontLanguage[];
}

export interface NoonnuFontVariant {
  key: string;
  label: string;
  weight: number;
  style: "normal" | "italic";
  url: string;
  source_kind?: string;
  archive_member?: string;
}

export interface NoonnuFontFamily {
  id: number;
  name: string;
  name_en: string;
  designer: string;
  variant_count: number;
  page_url: string;
  preview: NoonnuFontVariant | null;
}

export interface NoonnuFontDetail {
  registered_variants?: Record<string, string>;
  id: number;
  name: string;
  designer: string;
  page_url: string;
  download_page_url: string | null;
  variants: NoonnuFontVariant[];
  permissions: Record<string, string>;
  license_text: string;
  can_import: boolean;
  unavailable_reason: string | null;
  source_audit?: { checked_at: string; status: string } | null;
  download_sources?: Array<{ url: string; label: string; kind: string }>;
}

export interface NoonnuFontSearchResult {
  items: NoonnuFontFamily[];
  total: number;
  page: number;
  has_more: boolean;
  source_audit?: { catalog_total?: number; verified_downloads?: number; checked_at?: string };
}

export interface GoogleFontFamily {
  registered_variants?: Record<string, string>;
  family: string;
  display_name: string;
  category: string;
  subsets: string[];
  variants: string[];
}

export interface GoogleFontSearchResult {
  items: GoogleFontFamily[];
  total: number;
  offset: number;
  limit: number;
  catalog_total: number;
  korean_total: number;
}

export interface WorkspaceSummary {
  service: string;
  environment: string;
  storage_provider: string;
  execution_backend: string;
  references: number;
  canvases: number;
  workflows: number;
  formats: number;
  runs: number;
  regular_runs: number;
  canvas_runs: number;
  active_runs: number;
  experiments: number;
  recorded_cost_usd: number;
  images: number;
  characters: number;
  videos: number;
  audio: number;
  artifacts: number;
}

export interface ProjectSkillRecord {
  id: string;
  display_name: string;
  description: string;
  version: string;
  version_number: number;
  lifecycle: "ACTIVE" | "DEPRECATED" | "RETIRED" | "BLOCKED";
  source: "bundled" | "upload" | "seed" | "database";
  enabled: boolean;
}

export interface CharacterProfile {
  height_cm?: number | null;
  weight_kg?: number | null;
  shoulder_cm?: number | null;
  chest_cm?: number | null;
  underbust_cm?: number | null;
  waist_cm?: number | null;
  hip_cm?: number | null;
  build?: string;
  face?: string;
  skin?: string;
  features?: string;
  generation_notes?: string;
  review_notes?: string;
}

export interface CharacterLibrarySettings {
  parent_id: string | null;
  look_name: string;
  look_description?: string;
  profile?: CharacterProfile;
  cover_id: string | null;
  pinned_ids: string[];
}

export interface CharacterRecord {
  library?: CharacterLibrarySettings;
  reference_images?: CharacterRecord["images"];
  id: string;
  created_at: string;
  name: string;
  synopsis: string;
  model_alias: string;
  exact_model_id: string;
  cover_url?: string;
  image_count: number;
  images: Array<{ artifact_id: string; role: string; url: string }>;
  lora?: {
    status: "UNTRAINED" | "IN_QUEUE" | "IN_PROGRESS" | "READY" | "FAILED" | "CANCELLED";
    trigger_word: string;
    training_artifact_id?: string;
    artifact_id?: string;
    weights_url?: string;
    base_model: string;
    error?: string;
  };
}

export interface CharacterLoraTrainingState {
  character_id: string;
  status: NonNullable<CharacterRecord["lora"]>["status"];
  trigger_word: string;
  training_artifact_id?: string;
  lora_artifact_id?: string;
  weights_url?: string;
  base_model: string;
  request_id?: string;
  error?: string;
}

export interface WorkflowBindingDefinition {
  target: { node_id: string; path: string };
  value: { kind: "input"; key: string } | { kind: "template"; template: string; input_keys: string[] };
}

export interface WorkflowOutputDefinition {
  port_key?: string;
  key: string;
  label: string;
  node_id: string;
  port_type: string;
  primary: boolean;
}

export interface WorkflowDraftContract {
  schema_version: "workflow.contract.draft.v1";
  inputs: WorkflowInputDefinition[];
  bindings: WorkflowBindingDefinition[];
  outputs: WorkflowOutputDefinition[];
}

export interface CanvasDocument {
  document?: CanvasDocumentV1 | null;
  id: string;
  created_at: string;
  updated_at: string;
  name: string;
  nodes: Array<Record<string, unknown>>;
  edges: Array<Record<string, unknown>>;
  node_count: number;
  edge_count: number;
  active_run_id?: string;
  workflow_definition_id?: string;
  base_version_id?: string;
  revision: number;
  draft_contract: WorkflowDraftContract;
  storage_schema_version: "canvas.document.v1" | "canvas.legacy.v1";
  last_run?: { id: string; status: string; progress: number; created_at: string };
}

export interface CanvasDocumentV1 {
  schema_version: "canvas.document.v1";
  graph: {
    schema_version: "canvas.graph.v1";
    nodes: Array<Record<string, unknown>>;
    elements: Array<Record<string, unknown>>;
    edges: Array<Record<string, unknown>>;
  };
  runtime: {
    schema_version: "canvas.runtime.v1";
    nodes: Record<string, Record<string, unknown>>;
  };
}

export interface CanvasPackageImport extends CanvasDocument {
  import_warnings: string[];
  package_source: { canvas_id?: string; name?: string; revision?: number };
}

export interface WorkflowDefinitionRecord {
  id: string;
  created_at: string;
  updated_at: string;
  name: string;
  description: string;
  status: "ACTIVE" | "ARCHIVED";
  draft_canvas_id: string;
  current_version_id?: string;
  current_version_number?: number;
  version_count: number;
  tags: string[];
}

export interface WorkflowInputDefinition {
  key: string;
  label: string;
  description?: string;
  type: "string" | "prompt" | "integer" | "number" | "boolean" | "enum" | "artifact" | "character" | "model_alias";
  required?: boolean;
  default?: unknown;
  options?: Array<string | number>;
  validation?: Record<string, unknown>;
}

export interface WorkflowVersionRecord {
  id: string;
  created_at: string;
  workflow_definition_id: string;
  version_number: number;
  schema_version: "workflow.version.v1";
  graph: { schema_version: string; nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> };
  input_schema: { schema_version: string; inputs: WorkflowInputDefinition[] };
  bindings: { schema_version: string; bindings: Array<Record<string, unknown>> };
  output_schema: { schema_version: string; outputs: Array<Record<string, unknown>> };
  content_hash: string;
  source_canvas_id: string;
  source_canvas_revision: number;
  release_notes: string;
  published_by: string;
  published_at: string;
  warnings?: string[];
}

export interface WorkflowAnnotationRecord {
  id: string;
  created_at: string;
  updated_at: string;
  workflow_definition_id: string;
  workflow_version_id?: string;
  node_id?: string;
  body: string;
  position: { x?: number; y?: number };
  color: string;
  revision: number;
  created_by: string;
  updated_by: string;
}

export interface NodeDefinitionRecord {
  schema_version: "node.definition.v1";
  type_key: string;
  contract_version: number;
  definition_digest: string;
  lifecycle: "ACTIVE" | "DEPRECATED" | "RETIRED" | "BLOCKED";
  display: {
    label: string;
    description: string;
    category: "Quick" | "References" | "Image" | "Video" | "Audio" | "Utilities" | "Advanced";
    icon: string;
    cost_label?: string;
    keywords: string[];
  };
  ports: {
    inputs: Array<{ key: string; type: string; label: string; required: boolean; multiple: boolean }>;
    outputs: Array<{ key: string; type: string; label: string; required: boolean; multiple: boolean }>;
  };
  config_schema: {
    type: "object";
    additionalProperties: false;
    required?: string[];
    properties: Record<string, {
      type: "string" | "integer" | "number" | "boolean" | "object" | "array";
      title?: string;
      description?: string;
      default?: unknown;
      enum?: Array<string | number>;
      minimum?: number;
      maximum?: number;
      exclusiveMinimum?: number;
      minLength?: number;
      maxLength?: number;
      pattern?: string;
      "x-enum-labels"?: Record<string, string>;
      "x-workflow-input"?: { enabled: boolean; type: string };
    }>;
  };
  binding_policy: { workflow_inputs: "schema" | "none" };
  execution: {
    kind: "source" | "provider" | "local" | "human_gate" | "composite";
    executor: string;
    revision: string;
    provider: string;
    model_alias: string;
    model_families: string[];
    single_attempt?: boolean;
    approval_schema?: Record<string, unknown>;
  };
  editor: { kind: "generic" | "legacy" | "custom"; ref?: string };
  artifact_contract: {
    primary_type: string;
    schema_id: string;
    input_roles: Record<string, string>;
    output_role: string;
  };
}

export interface CostSummary {
  version: number;
  status: "pending" | "unreported" | "partial" | "legacy" | "calculated" | "recorded" | "no_charge";
  currency: "USD";
  known_cost_usd: string;
  amount_usd: string | null;
  unresolved_calls: number;
  call_count: number;
  reason?: string | null;
}

export interface ProviderCostRecord {
  id: string;
  created_at: string;
  provider: string;
  operation: string;
  model: string;
  requested_model: string;
  provider_request_id: string | null;
  status: CostSummary["status"];
  outcome: string;
  amount_usd: string | null;
  usage: Record<string, unknown>;
  pricing: Record<string, unknown>;
  reason: string | null;
}

export interface WorkflowRunRecord {
  id: string;
  created_at: string;
  run_type: "generation" | "canvas" | "workflow" | "experiment" | "provider";
  name: string;
  status: string;
  progress: number;
  cost_usd: number;
  cost_summary?: CostSummary;
  estimated_cost_usd?: number;
  nodes_done: number;
  nodes_total: number;
  attempt_count: number;
  duration_ms?: number;
  workflow_definition_id?: string;
  workflow_version_id?: string;
}

export interface CanvasNodeRunRecord {
  id: string;
  created_at: string;
  canvas_node_id: string;
  node_key: string;
  status: string;
  progress: number;
  attempt_count: number;
  provider_request_id?: string;
  provider_operation_id?: string;
  request_hash?: string;
  output_artifact_ids: string[];
  output: ExperimentOutput | Record<string, never>;
  duration_ms: number;
  cost_usd: number;
  cost_summary?: CostSummary;
  error?: string;
  logs: string[];
}

export interface CanvasRunRecord {
  id: string;
  created_at: string;
  canvas_id: string;
  name: string;
  status: string;
  progress: number;
  graph: Record<string, unknown>;
  node_runs: CanvasNodeRunRecord[];
  source_type: "CANVAS_DRAFT" | "WORKFLOW_VERSION";
  workflow_definition_id?: string;
  workflow_version_id?: string;
  inputs: Record<string, unknown>;
  model_snapshot: Record<string, unknown>;
  compiler_version?: string;
  cost_summary?: CostSummary;
}

export interface ExperimentOutput {
  kind: "image" | "video" | "audio" | "text" | "json";
  title: string;
  url?: string;
  text?: string;
  mimeType?: string;
  characterId?: string;
  imageCount?: number;
  images?: { url: string; title: string; artifactId: string }[];
}

export interface ExperimentRun {
  id: string;
  created_at: string;
  canvas_id: string;
  node_id: string;
  node_key: string;
  status: string;
  execution_mode: string;
  prompt: string;
  model_alias: string;
  exact_model_id: string;
  parameters: Record<string, unknown>;
  inputs: Array<Record<string, unknown>>;
  request_hash: string;
  provider_request_id?: string;
  output_artifact_ids: string[];
  output: ExperimentOutput;
  duration_ms: number;
  cost_usd: number;
  cost_summary?: CostSummary;
  cache_hit: boolean;
  cached_from_id?: string;
  is_baseline: boolean;
  error?: string;
}

export interface CreateExperimentInput {
  canvas_id: string;
  node_id: string;
  node_key: string;
  prompt: string;
  model_alias: string;
  parameters: Record<string, unknown>;
  inputs: Array<Record<string, unknown>>;
}

export type PoseFile = { artifact_id: string; url: string };
export type PoseSettings = {
  name: string; scene: string; preset: string; aspect: string;
  projection: "perspective" | "orthographic"; framing: number[];
};
export type CharacterPoseRecord = {
  id: string; character_id: string; created_at: string; provider: string;
  document: PoseSettings & { pose: unknown; dimensions: Record<string, number>; width: number; height: number };
  files: Record<"png" | "glb" | "blend", PoseFile>;
};

export interface UploadedArtifact {
  artifact_id: string;
  type: "Image" | "Video" | "Audio" | "Text" | "Model3D";
  content_type: string;
  size_bytes: number;
  filename: string;
  source_url?: string;
  downloader_provider?: string;
  url: string;
}

export interface ArtifactListItem {
  id: string;
  created_at: string;
  type: "Image" | "Video" | "Audio" | "Text" | "Model3D" | "CharacterReference" | "CharacterReferenceSet" | "Character3D" | "Character3DValidated" | "CharacterRigged" | "MotionSourceVideo" | "MotionRaw" | "MotionClean" | "AnimatedCharacter" | "BlendFile" | "MetadataJSON" | "VideoPreview" | "FinalVideo" | "ReferenceAnalysis" | "ReferenceAudioMix" | "ReferenceTranscript" | "ReferenceSubtitle" | "ReferenceVocals" | "ReferenceAccompaniment";
  content_type: string;
  size_bytes: number;
  filename: string;
  source: string;
  duration_ms: number;
  url: string;
}

export interface LibraryPage<T> {
  items: T[];
  total: number;
  offset: number;
  limit: number;
  has_more: boolean;
  facets?: { creators: string[]; collections: string[] };
  summary?: { total: number; ready: number; processing: number; approved: number };
  counts?: Record<AssetLibraryView | "total", number>;
  asset_total?: number;
}

export type AssetLibraryView = "results" | "all" | "inbox" | "archived";
export type AssetLibraryRole = "source" | "intermediate" | "result" | "unknown";
export type AssetLibraryExtent = "full" | "segment" | "frame" | "unknown";
export interface AssetLibraryFilters {
  q: string;
  view: AssetLibraryView;
  role?: AssetLibraryRole;
  extent?: AssetLibraryExtent;
  tag: string;
  grouped: boolean;
  sort: "newest" | "oldest" | "name";
}
export interface AssetLibraryItem extends ArtifactListItem {
  title: string;
  custom_title: string | null;
  role: AssetLibraryRole;
  extent: AssetLibraryExtent;
  role_override: AssetLibraryRole | null;
  extent_override: AssetLibraryExtent | null;
  preferred: boolean;
  archived: boolean;
  reviewed: boolean;
  tags: string[];
  collections: Array<{ id: string; name: string }>;
  stack_id: string | null;
  stack_name: string | null;
  stack_kind: "versions" | "variants" | null;
  stack_size: number;
  parent_count: number;
  child_count: number;
  start_seconds: number | null;
}
export interface AssetLibraryChanges {
  title?: string | null;
  role?: AssetLibraryRole | null;
  extent?: AssetLibraryExtent | null;
  preferred?: boolean;
  archived?: boolean;
  reviewed?: boolean;
  tags?: string[];
  add_tags?: string[];
  add_collection_id?: string;
  remove_collection_id?: string;
  unstack?: boolean;
}
export interface AssetCollection {
  id: string;
  name: string;
  filters: AssetLibraryFilters | null;
  count: number;
}
export interface AssetLibraryDetail {
  asset: AssetLibraryItem;
  related: Array<{ direction: "source" | "derived"; relation: string; asset: { id: string; type: string; title: string; url: string | null } }>;
}

export interface ArtifactDetail {
  id: string;
  created_at: string;
  type: ArtifactListItem["type"];
  schema_id?: string;
  uri: string;
  sha256: string;
  producer_node_run_id?: string;
  input_artifact_ids: string[];
  metadata: Record<string, unknown> & {
    filename?: string;
    source?: string;
    output?: { title?: string; text?: string; kind?: string };
    storage?: { content_type?: string; size_bytes?: number };
  };
}

export interface ImageEditDocument {
  version: "image-edit.v1";
  aspect_ratio: "original" | "1:1" | "4:5" | "9:16" | "16:9";
  transform: {
    rotation: number;
    zoom: number;
    offset_x: number;
    offset_y: number;
    flip_horizontal: boolean;
    flip_vertical: boolean;
  };
  adjustments: {
    brightness: number;
    contrast: number;
    saturation: number;
    blur: number;
    grayscale: number;
    sepia: number;
  };
  lighting: {
    enabled: boolean;
    x: number;
    y: number;
    intensity: number;
    radius: number;
    softness: number;
    color: string;
  };
}

export interface CapturedFrameArtifact extends ArtifactListItem {
  source_artifact_id: string;
  timestamp_ms: number;
}

export interface SceneSearchCandidate {
  index: number;
  timestamp_ms: number;
  score: number;
  reason: string;
  thumbnail_data_url: string;
}

export interface SceneSearchResult {
  search_id: string;
  source_artifact_id: string;
  prompt: string;
  provider: string;
  model_alias: string;
  exact_model_id: string;
  provider_request_id: string;
  source_duration_ms: number;
  candidates: SceneSearchCandidate[];
}

export interface SceneCaptureContext {
  search_id: string;
  search_prompt: string;
  search_score: number;
  search_reason: string;
  search_provider: "google" | "openai";
  search_model_alias: string;
  search_model: string;
  provider_request_id: string;
}

export interface ArtifactLineageNode extends ArtifactListItem {
  schema_id?: string;
  sha256: string;
  producer_node_run_id?: string;
  input_artifact_ids: string[];
  metadata: Record<string, unknown>;
  derivation: {
    operation: string;
    title: string;
    description: string;
    prompt?: string;
    model_alias?: string;
    exact_model_id?: string;
    parameters: Record<string, unknown>;
    request_hash?: string;
    execution_mode?: string;
  };
  is_root: boolean;
}

export interface ArtifactLineageEdge {
  id: string;
  created_at: string;
  parent_artifact_id: string;
  child_artifact_id: string;
  role: string;
  ordinal: number;
  operation_id?: string;
  metadata: Record<string, unknown>;
}

export interface ArtifactLineageGraph {
  root_artifact_id: string;
  direction: "ancestors" | "descendants" | "both";
  depth: number;
  nodes: ArtifactLineageNode[];
  edges: ArtifactLineageEdge[];
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const hasFormBody = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...(hasFormBody ? {} : { "content-type": "application/json" }), ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(body.detail ?? `API request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

async function requestBlob(path: string): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(`${API_BASE}${path}`);
  if (!response.ok) {
    const body = await response.json().catch(() => ({ detail: response.statusText }));
    throw new Error(body.detail ?? `API request failed (${response.status})`);
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? "canvas.frameflow";
  return { blob: await response.blob(), filename };
}

const EMPTY_CANVAS_DOCUMENT: CanvasDocumentV1 = {
  schema_version: "canvas.document.v1",
  graph: { schema_version: "canvas.graph.v1", nodes: [], elements: [], edges: [] },
  runtime: { schema_version: "canvas.runtime.v1", nodes: {} },
};

export const frameflowApi = {
  storageSettings: () => request<StorageConfiguration>("/settings/storage"),
  saveStorage: (values: Record<string, string | number>, baseProfileId?: string) => request<StorageProfile>("/settings/storage/profiles", { method: "POST", body: JSON.stringify({ values, base_profile_id: baseProfileId }) }),
  testStorage: (id: string) => request<{ok: boolean}>(`/settings/storage/profiles/${encodeURIComponent(id)}/test`, { method: "POST" }),
  activateStorage: (id: string) => request<StorageConfiguration>(`/settings/storage/profiles/${encodeURIComponent(id)}/activate`, { method: "POST" }),
  rotateStorageCredentials: (id: string, values: Record<string, string>) => request<StorageProfile>(`/settings/storage/profiles/${encodeURIComponent(id)}/credentials`, { method: "PUT", body: JSON.stringify({values}) }),
  health: () => request<{ status: string; service: string; google_configured: boolean; openai_configured: boolean; tripo_configured: boolean; generation_provider_mode: string; video_downloader_provider: string; storage_provider: string; execution_backend: string }>("/health"),
  listNodeDefinitions: () => request<NodeDefinitionRecord[]>("/node-definitions?include_inactive=true"),
  listNodePortTypes: () => request<NodePortTypeRegistryRecord>("/node-port-types"),
  listSkills: (includeDisabled = false) => request<ProjectSkillRecord[]>(`/skills${includeDisabled ? "?include_disabled=true" : ""}`),
  registerSkill: (file: File) => {
    const body = new FormData();
    body.append("file", file, file.name);
    return request<ProjectSkillRecord & { created: boolean }>("/skills", { method: "POST", body });
  },
  listSkillVersions: (skillId: string) => request<ProjectSkillRecord[]>(`/skills/${encodeURIComponent(skillId)}/versions`),
  activateSkillVersion: (skillId: string, version: number) => request<ProjectSkillRecord>(`/skills/${encodeURIComponent(skillId)}/versions/${version}/activate`, { method: "POST" }),
  setSkillEnabled: (skillId: string, enabled: boolean) => request<ProjectSkillRecord>(`/skills/${encodeURIComponent(skillId)}/installation?enabled=${String(enabled)}`, { method: "PUT" }),
  workspaceSummary: () => request<WorkspaceSummary>("/workspace/summary"),
  listCharacters: () => request<CharacterRecord[]>("/characters"),
  listCharacterPoses: (id: string) => request<CharacterPoseRecord[]>(`/characters/${encodeURIComponent(id)}/poses`),
  saveCharacterPose: (id: string, settings: PoseSettings, png: File, glb: File) => {
    const body = new FormData();
    body.set("settings", JSON.stringify(settings));
    body.set("png", png);
    body.set("glb", glb);
    return request<CharacterPoseRecord>(`/characters/${encodeURIComponent(id)}/poses`, { method: "POST", body });
  },
  editCharacterLibrary: (id: string, changes: Partial<CharacterLibrarySettings> & { profile_owner_id?: string }) => request<CharacterLibrarySettings>(`/characters/${encodeURIComponent(id)}/library`, { method: "PATCH", body: JSON.stringify(changes) }),
  startCharacterLoraTraining: (characterId: string, payload: { image_artifact_ids?: string[]; trigger_word: string; steps?: number; learning_rate?: number }) => request<CharacterLoraTrainingState>(`/characters/${characterId}/lora-training`, { method: "POST", body: JSON.stringify(payload) }),
  getCharacterLoraTraining: (characterId: string) => request<CharacterLoraTrainingState>(`/characters/${characterId}/lora-training`),
  listCanvases: () => request<CanvasDocument[]>("/canvases"),
  createCanvas: (name = "Untitled canvas", document = EMPTY_CANVAS_DOCUMENT) => request<CanvasDocument>("/canvases", { method: "POST", body: JSON.stringify({ name, document }) }),
  getCanvas: (canvasId: string) => request<CanvasDocument>(`/canvases/${canvasId}`),
  saveCanvas: (canvasId: string, payload: { name: string; document?: CanvasDocumentV1; nodes?: Array<Record<string, unknown>>; edges?: Array<Record<string, unknown>>; active_run_id?: string; expected_revision?: number; draft_contract?: WorkflowDraftContract }) => request<CanvasDocument>(`/canvases/${canvasId}`, { method: "PUT", body: JSON.stringify(payload) }),
  exportCanvasPackage: (canvasId: string) => requestBlob(`/canvases/${canvasId}/export`),
  importCanvasPackage: (file: File) => {
    const body = new FormData();
    body.append("file", file, file.name);
    return request<CanvasPackageImport>("/canvases/import", { method: "POST", body });
  },
  deleteCanvas: (canvasId: string) => request<void>(`/canvases/${canvasId}`, { method: "DELETE" }),
  listWorkflows: () => request<WorkflowDefinitionRecord[]>("/workflows"),
  createWorkflow: (payload: { name: string; description?: string; tags?: string[]; source_canvas_id?: string }) => request<WorkflowDefinitionRecord>("/workflows", { method: "POST", body: JSON.stringify(payload) }),
  getWorkflow: (workflowId: string) => request<WorkflowDefinitionRecord>(`/workflows/${workflowId}`),
  updateWorkflow: (workflowId: string, payload: { name?: string; description?: string; tags?: string[] }) => request<WorkflowDefinitionRecord>(`/workflows/${workflowId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  archiveWorkflow: (workflowId: string) => request<WorkflowDefinitionRecord>(`/workflows/${workflowId}/archive`, { method: "POST" }),
  activateWorkflow: (workflowId: string) => request<WorkflowDefinitionRecord>(`/workflows/${workflowId}/activate`, { method: "POST" }),
  publishWorkflow: (workflowId: string, payload: { expected_canvas_revision: number; release_notes?: string }) => request<WorkflowVersionRecord>(`/workflows/${workflowId}/publish`, { method: "POST", body: JSON.stringify(payload) }),
  restoreWorkflowDraft: (workflowId: string, version: number, payload: { expected_canvas_id: string; expected_canvas_revision: number }) => request<{ canvas_id: string; preserved_canvas_id: string; base_version_id: string }>(`/workflows/${workflowId}/versions/${version}/restore-draft`, { method: "POST", body: JSON.stringify(payload) }),
  listWorkflowVersions: (workflowId: string) => request<WorkflowVersionRecord[]>(`/workflows/${workflowId}/versions`),
  getWorkflowVersion: (workflowId: string, version: number) => request<WorkflowVersionRecord>(`/workflows/${workflowId}/versions/${version}`),
  listWorkflowVersionAnnotations: (workflowId: string, version: number) => request<WorkflowAnnotationRecord[]>(`/workflows/${workflowId}/versions/${version}/annotations`),
  createWorkflowVersionAnnotation: (workflowId: string, version: number, payload: { body: string; node_id?: string; position?: { x: number; y: number }; color?: string }) => request<WorkflowAnnotationRecord>(`/workflows/${workflowId}/versions/${version}/annotations`, { method: "POST", body: JSON.stringify(payload) }),
  updateWorkflowAnnotation: (annotationId: string, payload: { expected_revision: number; body?: string; position?: { x: number; y: number }; color?: string }) => request<WorkflowAnnotationRecord>(`/workflow-annotations/${annotationId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteWorkflowAnnotation: (annotationId: string) => request<void>(`/workflow-annotations/${annotationId}`, { method: "DELETE" }),
  runWorkflow: (workflowId: string, payload: { version?: number; inputs: Record<string, unknown> }) => request<CanvasRunRecord>(`/workflows/${workflowId}/runs`, { method: "POST", body: JSON.stringify(payload) }),
  inspectReferences: (urls: string[]) => request<InspectResult[]>("/references/inspect", { method: "POST", body: JSON.stringify({ urls }) }),
  referencePage: (options: { q: string; rights: string; status: string; creator?: string; collection?: string; analysis?: string; offset: number; limit: number }, signal?: AbortSignal) => {
    const query = new URLSearchParams({ ...options, offset: String(options.offset), limit: String(options.limit) });
    return request<LibraryPage<ReferenceRecord>>(`/references/page?${query}`, { signal });
  },
  artifactPage: (types: ArtifactListItem["type"][], q: string, offset: number, limit: number, signal?: AbortSignal) => {
    const query = new URLSearchParams({ types: types.join(","), q, offset: String(offset), limit: String(limit) });
    return request<LibraryPage<ArtifactListItem>>(`/artifacts/page?${query}`, { signal });
  },
  assetLibraryPage: (options: AssetLibraryFilters & { types: string; collection_id?: string; stack_id?: string; offset: number; limit: number }, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    Object.entries(options).forEach(([key, value]) => { if (value !== undefined && value !== "") query.set(key, String(value)); });
    return request<LibraryPage<AssetLibraryItem>>(`/asset-library/page?${query}`, { signal });
  },
  assetLibraryDetail: (id: string, signal?: AbortSignal) => request<AssetLibraryDetail>(`/asset-library/items/${encodeURIComponent(id)}`, { signal }),
  updateAssetLibrary: (artifactIds: string[], changes: AssetLibraryChanges) => request<{ items: AssetLibraryItem[] }>("/asset-library/items", { method: "PATCH", body: JSON.stringify({ artifact_ids: artifactIds, changes }) }),
  createAssetStack: (artifactIds: string[], name: string, kind: "versions" | "variants") => request<{ id: string; name: string; kind: string }>("/asset-library/stacks", { method: "POST", body: JSON.stringify({ artifact_ids: artifactIds, name, kind }) }),
  assetCollections: (signal?: AbortSignal) => request<AssetCollection[]>("/asset-library/collections", { signal }),
  createAssetCollection: (name: string, filters?: AssetLibraryFilters) => request<AssetCollection>("/asset-library/collections", { method: "POST", body: JSON.stringify({ name, filters }) }),
  deleteAssetCollection: (id: string) => request<void>(`/asset-library/collections/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listReferences: () => request<ReferenceRecord[]>("/references"),
  importReference: (metadata: InspectResult, rightsBasis: ReferenceRecord["rights_basis"] = "analysis_only") => request<{ reference_id: string; deduplicated: boolean; artifact_ids: string[] }>("/references/import", { method: "POST", body: JSON.stringify({ metadata, rights_basis: rightsBasis, allow_generation_input: ["owned", "licensed", "creative_commons"].includes(rightsBasis), allow_direct_asset_use: ["owned", "licensed"].includes(rightsBasis) }) }),
  createReferenceSet: (name: string, referenceIds: string[]) => request<{ id: string; name: string; reference_ids: string[] }>("/reference-sets", { method: "POST", body: JSON.stringify({ name, reference_ids: referenceIds }) }),
  extractFormat: (referenceSetId: string, name: string) => request<{ id: string; name: string; artifact_id: string }>("/format-runs", { method: "POST", body: JSON.stringify({ reference_set_id: referenceSetId, name }) }),
  listFormats: () => request<FormatRecord[]>("/formats"),
  createFormatVariants: (formatId: string, count = 1) => request<Array<{ id: string; name: string }>>(`/formats/${formatId}/variants`, { method: "POST", body: JSON.stringify({ count, distance: "medium", variation_axes: ["visual_motion"] }) }),
  listRuns: () => request<RunRecord[]>("/runs"),
  listWorkflowRuns: () => request<WorkflowRunRecord[]>("/workflow-runs"),
  listCosts: (ownerId: string, offset = 0) => request<ProviderCostRecord[]>(`/costs?${new URLSearchParams({ owner_id: ownerId, limit: "100", offset: String(offset) })}`),
  listModels: () => request<ModelRecord[]>("/models"),
  registerModel: (model: { logical_alias: string; exact_model_id: string; provider_key: string; modality: string }) => request<ModelRecord>("/models", { method: "POST", body: JSON.stringify(model) }),
  setModelEnabled: (alias: string, enabled: boolean) => request<{ logical_alias: string; enabled: boolean }>(`/models/${encodeURIComponent(alias)}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  syncOpenAIModels: () => request<{ added: string[]; skipped: string[]; discovered: number }>("/models/sync/openai", { method: "POST" }),
  listFonts: (includeRetired = false) => request<RegisteredFont[]>(`/fonts${includeRetired ? "?include_retired=true" : ""}`),
  fontPage: (options: FontPageQuery, signal?: AbortSignal) => request<FontPage>(`/fonts/page?${new URLSearchParams(Object.entries(options).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]))}`, { signal }),
  fontFacets: (includeRetired = false, signal?: AbortSignal) => request<FontFacets>(`/fonts/facets?include_retired=${includeRetired}`, { signal }),
  getFont: (id: string, signal?: AbortSignal) => request<RegisteredFont>(`/fonts/${encodeURIComponent(id)}`, { signal }),
  selectedFonts: (ids: string[], signal?: AbortSignal) => request<RegisteredFont[]>(`/fonts/selected?${new URLSearchParams(ids.map((id) => ["ids", id]))}`, { signal }),
  fontLanguages: () => request<FontLanguageCatalog>("/fonts/languages"),
  searchNoonnuFonts: (query: string, page = 1, signal?: AbortSignal) => request<NoonnuFontSearchResult>(`/fonts/noonnu?${new URLSearchParams({ q: query, page: String(page) })}`, { signal }),
  getNoonnuFont: (fontId: number, signal?: AbortSignal) => request<NoonnuFontDetail>(`/fonts/noonnu/${fontId}`, { signal }),
  importNoonnuFont: (fontId: number, variant: string) => request<RegisteredFont & { created: boolean }>("/fonts/noonnu/import", { method: "POST", body: JSON.stringify({ font_id: fontId, variant }) }),
  searchGoogleFonts: (query: string, koreanOnly: boolean, offset = 0, signal?: AbortSignal) => {
    const params = new URLSearchParams({ q: query, korean_only: String(koreanOnly), offset: String(offset), limit: "12" });
    return request<GoogleFontSearchResult>(`/fonts/google?${params}`, { signal });
  },
  importGoogleFont: (family: string, variant: string) => request<RegisteredFont & { created: boolean }>("/fonts/google/import", {
    method: "POST", body: JSON.stringify({ family, variant }),
  }),
  registerFont: (file: File, options: { display_name?: string; license_name?: string } = {}) => {
    const body = new FormData();
    body.append("file", file, file.name);
    if (options.display_name) body.append("display_name", options.display_name);
    if (options.license_name) body.append("license_name", options.license_name);
    return request<RegisteredFont & { created: boolean }>("/fonts", { method: "POST", body });
  },
  updateFont: (fontId: string, payload: Partial<Pick<RegisteredFont, "display_name" | "size_adjust" | "baseline_shift" | "lifecycle" | "license_name" | "tags">>) => request<RegisteredFont>(`/fonts/${encodeURIComponent(fontId)}`, { method: "PATCH", body: JSON.stringify(payload) }),
  listProviderSettings: () => request<ProviderSetting[]>("/settings/providers"),
  updateProviderSettings: (provider: ProviderSetting["provider"], payload: { enabled: boolean; auth_method?: string; values: Record<string, string>; clear_fields?: string[] }) => request<ProviderSetting>(`/settings/providers/${provider}`, { method: "PUT", body: JSON.stringify(payload) }),
  createExperiment: (payload: CreateExperimentInput) => request<ExperimentRun>("/experiments", { method: "POST", body: JSON.stringify(payload) }),
  listExperiments: (canvasId: string, nodeId?: string, limit = 20) => {
    const query = new URLSearchParams({ canvas_id: canvasId, limit: String(limit) });
    if (nodeId) query.set("node_id", nodeId);
    return request<ExperimentRun[]>(`/experiments?${query}`);
  },
  setExperimentBaseline: (experimentId: string) => request<ExperimentRun>(`/experiments/${experimentId}/baseline`, { method: "POST" }),
  uploadArtifact: (file: File) => {
    const body = new FormData();
    body.append("file", file, file.name);
    return request<UploadedArtifact>("/artifacts/upload", { method: "POST", body });
  },
  importArtifactUrl: (url: string) => request<UploadedArtifact>("/artifacts/import-url", { method: "POST", body: JSON.stringify({ url }) }),
  listArtifacts: (types: ArtifactListItem["type"][] = ["Image", "Video", "FinalVideo"], limit = 500, offset = 0) => {
    const query = new URLSearchParams({ types: types.join(","), limit: String(limit), offset: String(offset) });
    return request<ArtifactListItem[]>(`/artifacts?${query}`);
  },
  listAllArtifacts: async (types: ArtifactListItem["type"][] = ["Image", "Video", "FinalVideo"]) => {
    const assets: ArtifactListItem[] = [];
    const pageSize = 500;
    while (true) {
      const query = new URLSearchParams({ types: types.join(","), limit: String(pageSize), offset: String(assets.length) });
      const page = await request<ArtifactListItem[]>(`/artifacts?${query}`);
      assets.push(...page);
      if (page.length < pageSize) return assets;
    }
  },
  getArtifact: (artifactId: string) => request<ArtifactDetail>(`/artifacts/${artifactId}`),
  getArtifactJson: (artifactId: string) => request<unknown>(`/artifacts/${encodeURIComponent(artifactId)}/content`),
  createAudioAsset: (artifactId: string) => request<UploadedArtifact>(`/artifacts/${artifactId}/audio-asset`, { method: "POST" }),
  saveManualImageEdit: (artifactId: string, image: Blob, document: ImageEditDocument) => {
    const body = new FormData();
    body.append("file", new File([image], `edited-${artifactId}.png`, { type: "image/png" }));
    body.append("edit_document", JSON.stringify(document));
    return request<ArtifactListItem>(`/artifacts/${artifactId}/image-edits`, { method: "POST", body });
  },
  captureVideoFrame: (artifactId: string, timestampMs: number, context?: SceneCaptureContext) => request<CapturedFrameArtifact>(`/artifacts/${artifactId}/capture-frame`, { method: "POST", body: JSON.stringify({ timestamp_ms: timestampMs, ...context }) }),
  searchVideoScenes: (artifactId: string, prompt: string, provider: "google" | "openai", modelAlias: string, candidateCount = 4, sampleCount = 12) => request<SceneSearchResult>(`/artifacts/${artifactId}/scene-search`, { method: "POST", body: JSON.stringify({ prompt, provider, model_alias: modelAlias, candidate_count: candidateCount, sample_count: sampleCount }) }),
  getArtifactLineage: (artifactId: string, direction: ArtifactLineageGraph["direction"] = "both", depth = 8) => {
    const query = new URLSearchParams({ direction, depth: String(depth) });
    return request<ArtifactLineageGraph>(`/artifacts/${artifactId}/lineage?${query}`);
  },
  createCanvasRun: (payload: { canvas_id: string; name: string; canvas_revision?: number; target_node_id?: string }) => request<CanvasRunRecord>("/canvas-runs", { method: "POST", body: JSON.stringify(payload) }),
  getCanvasRun: (runId: string) => request<CanvasRunRecord>(`/canvas-runs/${runId}`),
  cancelCanvasRun: (runId: string) => request<CanvasRunRecord>(`/canvas-runs/${runId}/cancel`, { method: "POST" }),
  selectCanvasCandidate: (runId: string, canvasNodeId: string, artifactId: string) => request<CanvasRunRecord>(`/canvas-runs/${runId}/nodes/${canvasNodeId}/select`, { method: "POST", body: JSON.stringify({ artifact_id: artifactId }) }),
  approveCanvasNode: (runId: string, canvasNodeId: string, parameters: Record<string, unknown>) => request<CanvasRunRecord>(`/canvas-runs/${runId}/nodes/${canvasNodeId}/approve`, { method: "POST", body: JSON.stringify({ parameters }) }),
  canvasRunEventsUrl: (runId: string) => `${API_BASE}/canvas-runs/${runId}/events`,
};


export interface StorageProfile {
  id: string;
  name: string;
  provider: "minio" | "r2" | "s3";
  endpoint_url?: string;
  public_endpoint_url?: string;
  account_id?: string;
  region: string;
  reference_bucket: string;
  formats_bucket: string;
  generation_bucket: string;
  renders_bucket: string;
  addressing_style: string;
  auth_mode?: string;
  signed_url_ttl_seconds: number;
  has_access_key: boolean;
  has_secret_key: boolean;
  has_session_token: boolean;
}
export interface StorageConfiguration { providers: string[]; active_profile_id: string | null; environment_provider: string; profiles: StorageProfile[] }
