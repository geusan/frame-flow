from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from .contracts import NodeDefinition, NodeExecutionContext, NodeExecutionResult, NodeExecutor
from .editor_refs import node_editor_ref_registry
from .executors.portrait import PreparePortrait, SpeechMotion, RenderPortrait, OverlayPortrait
from .executors.portrait.photo import OverlayPhotos
from .executors.template_layers import OverlayLayersExecutor, PlaceRegionExecutor, TextRegionExecutor
from .executors.narration import Narrate
from .executors.character_turnaround import CharacterTurnaroundExecutor, TurnaroundTo3DExecutor
from .executors.practice import StudyScreenExecutor, PracticeTrackExecutor, PracticeMotionExecutor, PracticeGuideExecutor
from .executors.performance_transfer import PerformanceTransferExecutor, VoiceConvertExecutor
from .executors.performance_edit import PerformanceEditExecutor
from .executors.reference_captions import ReferenceCaptionsExecutor
from .executors.frame_extract import FrameExtractExecutor
from .executors.image_animation import ImageAnimationExecutor
from .executors.omni_animation import OmniAnimationExecutor
from .executors.image_description import ImageDescriptionExecutor
from .executors.pose_review import PoseReviewExecutor
from .executors.prompt_section import PromptSectionExecutor
from .executors.prompt_combine import PromptCombineExecutor
from .executors.reference_motion_prompt import ReferenceMotionPromptExecutor
from .executors.portrait_edit import ExcerptExecutor, ReframeExecutor
from .executors.media_segments import VideoSegmentExecutor, AudioSegmentExecutor
from .executors.lip_sync import LipSyncExecutor
from .executors.reference_video import ReferenceVideoExecutor, PaddedReferenceVideoExecutor
from .executors import (
    AudioExtractExecutor,
    CaptionTimelineExecutor,
    FixtureProviderCapabilityExecutor,
    GenerationPolicyCapabilityExecutor,
    MediaQcCapabilityExecutor,
    MotionExtractCapabilityExecutor,
    ReferenceAnalysisCapabilityExecutor,
    ScriptFitCapabilityExecutor,
    ShotPlanCapabilityExecutor,
    SubtitleAlignCapabilityExecutor,
    TimelineCapabilityExecutor,
    VideoTranslateCapabilityExecutor,
    AutoRigExecutor,
    BlenderRenderExecutor,
    Character3DValidationExecutor,
    CharacterMultiviewReferenceExecutor,
    CharacterReferenceValidationExecutor,
    HumanoidMotionCleanupExecutor,
    HumanoidMotionExtractionExecutor,
    HumanoidMotionRetargetExecutor,
    ImageTo3DExecutor,
    MotionVideoValidationExecutor,
    TripoAutoRigExecutor,
    TripoImageTo3DExecutor,
    CharacterGenerationCapabilityExecutor,
    FalLoraImageCapabilityExecutor,
    FFmpegMediaCapabilityExecutor,
    FalLoraTrainingExecutor,
    ImageGenerationCapabilityExecutor,
    ImageMotionExecutor,
    MediaFrameLayoutExecutor,
    ImageStoryVideoExecutor,
    LegacyCompatibilityExecutor,
    LocalSubscriptionAgentExecutor,
    MediaStoryVideoExecutor,
    MotionControlVideoExecutor,
    MotionSegmentExecutor,
    SpeechGenerationCapabilityExecutor,
    RichSubtitleLayoutExecutor,
    SubtitleDesignExecutor,
    SubtitleLayoutExecutor,
    TextGenerationCapabilityExecutor,
    VideoRetimeExecutor,
    VideoGenerationCapabilityExecutor,
    VideoClipSelectExecutor,
    VideoCaptionBurnExecutor,
    VideoComposeExecutor,
    VideoConcatenateExecutor,
    VideoFrameApplyExecutor,
    VideoSplitExecutor,
    XAITextCapabilityExecutor,
)


class NodeRegistry:
    def __init__(self, *, definitions_dir: Path, executors: dict[str, NodeExecutor]) -> None:
        self._definitions: dict[tuple[str, int], NodeDefinition] = {}
        self._executors = executors
        for path in sorted(definitions_dir.glob("*.json")):
            document = json.loads(path.read_text())
            payloads = document if isinstance(document, list) else [document]
            for payload in payloads:
                definition = NodeDefinition.model_validate(payload)
                key = (definition.type_key, definition.contract_version)
                if key in self._definitions:
                    raise ValueError(f"duplicate Node Definition: {definition.type_key}@{definition.contract_version}")
                if definition.execution.executor not in executors:
                    raise ValueError(f"unregistered Node executor: {definition.execution.executor}")
                if definition.editor.kind == "custom" and not node_editor_ref_registry.contains(str(definition.editor.ref)):
                    raise ValueError(f"unregistered Node editor ref: {definition.editor.ref}")
                self._definitions[key] = definition

    def list(self, *, lifecycle: str | None = None) -> list[NodeDefinition]:
        definitions = sorted(self._definitions.values(), key=lambda item: (item.type_key, item.contract_version))
        return [item for item in definitions if lifecycle is None or item.lifecycle == lifecycle]

    def get(self, type_key: str, contract_version: int = 1) -> NodeDefinition | None:
        return self._definitions.get((type_key, contract_version))

    @staticmethod
    def uses_legacy_runtime(definition: NodeDefinition | None) -> bool:
        return bool(definition and definition.execution.executor == "legacy-compatibility")

    def execute(
        self,
        context: NodeExecutionContext,
        parameters: dict[str, Any],
        typed_inputs: list[dict[str, Any]],
    ) -> NodeExecutionResult:
        self.assert_runnable(context.definition)
        config = self.resolve_config(context.definition, parameters)
        return self._executors[context.definition.execution.executor].execute(context, config, typed_inputs)

    @staticmethod
    def assert_runnable(definition: NodeDefinition) -> None:
        if definition.lifecycle in {"BLOCKED", "RETIRED"}:
            raise ValueError(f"Node cannot run: {definition.type_key}@{definition.contract_version} is {definition.lifecycle}")

    def can_execute(self, context: NodeExecutionContext) -> bool:
        executor = self._executors[context.definition.execution.executor]
        supports = getattr(executor, "supports", None)
        return bool(supports(context)) if callable(supports) else True

    def runtime_revision(self, definition: NodeDefinition, resolved_config: dict[str, Any]) -> str:
        executor = self._executors[definition.execution.executor]
        revision = getattr(executor, "runtime_revision", None)
        return str(revision(definition, resolved_config)) if callable(revision) else definition.execution.revision

    @staticmethod
    def validate_object(schema: dict[str, Any], payload: dict[str, Any], *, label: str = "config") -> None:
        properties = dict(schema.get("properties") or {})
        if schema.get("additionalProperties") is False:
            unknown = sorted(key for key in payload if key not in properties)
            if unknown:
                raise ValueError(f"unknown {label} fields: {', '.join(unknown)}")
        missing = sorted(key for key in schema.get("required", []) if key not in payload or payload[key] is None)
        if missing:
            raise ValueError(f"missing required {label} fields: {', '.join(missing)}")
        for key, value in payload.items():
            field = properties.get(key)
            if not isinstance(field, dict) or value is None:
                continue
            field_type = field.get("type")
            valid = (
                field_type == "string" and isinstance(value, str)
                or field_type == "integer" and isinstance(value, int) and not isinstance(value, bool)
                or field_type == "number" and isinstance(value, (int, float)) and not isinstance(value, bool)
                or field_type == "boolean" and isinstance(value, bool)
                or field_type == "object" and isinstance(value, dict)
                or field_type == "array" and isinstance(value, list)
                or field_type is None
            )
            if not valid:
                raise ValueError(f"{label} field {key} must be {field_type}")
            if "enum" in field and value not in field["enum"]:
                raise ValueError(f"{label} field {key} must be one of {field['enum']}")
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                if "minimum" in field and value < field["minimum"]:
                    raise ValueError(f"{label} field {key} must be at least {field['minimum']}")
                if "maximum" in field and value > field["maximum"]:
                    raise ValueError(f"{label} field {key} must be at most {field['maximum']}")

    @staticmethod
    def resolve_config(definition: NodeDefinition, parameters: dict[str, Any]) -> dict[str, Any]:
        schema = definition.config_schema
        properties = dict(schema.get("properties") or {})
        unknown = sorted(key for key, value in parameters.items() if key not in properties and value is not None)
        if unknown and not NodeRegistry.uses_legacy_runtime(definition):
            raise ValueError(f"unknown config fields for {definition.type_key}: {', '.join(unknown)}")
        resolved: dict[str, Any] = {}
        for key, field in properties.items():
            value = parameters.get(key)
            if value is None:
                value = field.get("default")
            if value is None and key in schema.get("required", []):
                raise ValueError(f"missing required config field: {key}")
            if value is None:
                continue
            field_type = field.get("type")
            if field_type == "string" and not isinstance(value, str):
                raise ValueError(f"{key} must be a string")
            if field_type == "integer" and (not isinstance(value, int) or isinstance(value, bool)):
                raise ValueError(f"{key} must be an integer")
            if field_type == "number" and (not isinstance(value, (int, float)) or isinstance(value, bool)):
                raise ValueError(f"{key} must be a number")
            if field_type == "boolean" and not isinstance(value, bool):
                raise ValueError(f"{key} must be a boolean")
            if "enum" in field and value not in field["enum"]:
                raise ValueError(f"{key} must be one of {field['enum']}")
            if isinstance(value, str):
                if len(value) < int(field.get("minLength", 0)):
                    raise ValueError(f"{key} is too short")
                if "maxLength" in field and len(value) > int(field["maxLength"]):
                    raise ValueError(f"{key} is too long")
                if field.get("pattern") and not re.fullmatch(str(field["pattern"]), value):
                    raise ValueError(f"{key} has an invalid format")
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                if "minimum" in field and value < field["minimum"]:
                    raise ValueError(f"{key} must be at least {field['minimum']}")
                if "exclusiveMinimum" in field and value <= field["exclusiveMinimum"]:
                    raise ValueError(f"{key} must be greater than {field['exclusiveMinimum']}")
                if "maximum" in field and value > field["maximum"]:
                    raise ValueError(f"{key} must be at most {field['maximum']}")
            resolved[key] = value
        NodeRegistry.validate_object(schema, resolved)
        return resolved


node_registry = NodeRegistry(
    definitions_dir=Path(__file__).with_name("definitions"),
    executors={
        "audio-narrate": Narrate(),
        "avatar-prepare": PreparePortrait(),
        "avatar-motion": SpeechMotion(),
        "avatar-render": RenderPortrait(),
        "video-avatar_overlay": OverlayPortrait(),
        "video-photo-overlay": OverlayPhotos(),
        "text-region": TextRegionExecutor(),
        "place-region": PlaceRegionExecutor(),
        "overlay-layers": OverlayLayersExecutor(),
        "study-screen": StudyScreenExecutor(),
        "practice-track": PracticeTrackExecutor(),
        "practice-motion": PracticeMotionExecutor(),
        "practice-guide": PracticeGuideExecutor(),
        "audio-extract": AudioExtractExecutor(),
        "performance-transfer": PerformanceTransferExecutor(),
        "performance-edit": PerformanceEditExecutor(),
        "voice-convert": VoiceConvertExecutor(),
        "reference-captions": ReferenceCaptionsExecutor(),
        "frame-extract": FrameExtractExecutor(),
        "image-animation": ImageAnimationExecutor(),
        "omni-image-animation": OmniAnimationExecutor(),
        "image-description": ImageDescriptionExecutor(),
        "image-pose-review": PoseReviewExecutor(),
        "prompt-section": PromptSectionExecutor(),
        "prompt-combine": PromptCombineExecutor(),
        "reference-motion-prompt": ReferenceMotionPromptExecutor(),
        "video-excerpt": ExcerptExecutor(),
        "video-reframe": ReframeExecutor(),
        "video-segment": VideoSegmentExecutor(),
        "audio-segment": AudioSegmentExecutor(),
        "lip-sync": LipSyncExecutor(),
        "reference-video-generation": ReferenceVideoExecutor(),
        "reference-video-generation-padded": PaddedReferenceVideoExecutor(),
        "caption-timeline": CaptionTimelineExecutor(),
        "character-auto-rig": AutoRigExecutor(),
        "character-auto-rig-tripo": TripoAutoRigExecutor(),
        "character-image-to-3d": ImageTo3DExecutor(),
        "character-image-to-3d-tripo": TripoImageTo3DExecutor(),
        "character-model-validation": Character3DValidationExecutor(),
        "character-multiview-reference": CharacterMultiviewReferenceExecutor(),
        "character-turnaround": CharacterTurnaroundExecutor(),
        "character-turnaround-to-3d": TurnaroundTo3DExecutor(),
        "character-reference-validation": CharacterReferenceValidationExecutor(),
        "character-generation": LegacyCompatibilityExecutor((CharacterGenerationCapabilityExecutor(), FixtureProviderCapabilityExecutor())),
        "humanoid-motion-cleanup": HumanoidMotionCleanupExecutor(),
        "humanoid-motion-extraction": HumanoidMotionExtractionExecutor(),
        "humanoid-motion-retarget": HumanoidMotionRetargetExecutor(),
        "motion-video-validation": MotionVideoValidationExecutor(),
        "video-blender-render": BlenderRenderExecutor(),
        "fal-lora-training": FalLoraTrainingExecutor(),
        "ffmpeg-media": FFmpegMediaCapabilityExecutor(),
        "legacy-compatibility": LegacyCompatibilityExecutor((
            XAITextCapabilityExecutor(),
            TextGenerationCapabilityExecutor(),
            ImageGenerationCapabilityExecutor(),
            CharacterGenerationCapabilityExecutor(),
            FalLoraImageCapabilityExecutor(),
            VideoGenerationCapabilityExecutor(),
            SpeechGenerationCapabilityExecutor(),
            FFmpegMediaCapabilityExecutor(),
            ReferenceAnalysisCapabilityExecutor(),
            MotionExtractCapabilityExecutor(),
            SubtitleAlignCapabilityExecutor(),
            TimelineCapabilityExecutor(),
            VideoTranslateCapabilityExecutor(),
            GenerationPolicyCapabilityExecutor(),
            ScriptFitCapabilityExecutor(),
            ShotPlanCapabilityExecutor(),
            MediaQcCapabilityExecutor(),
            FixtureProviderCapabilityExecutor(),
        )),
        "image-story-video": ImageStoryVideoExecutor(),
        "image-motion": ImageMotionExecutor(),
        "media-frame-layout": MediaFrameLayoutExecutor(),
        "local-subscription-agent": LocalSubscriptionAgentExecutor(),
        "media-story-video": MediaStoryVideoExecutor(),
        "motion-control-video": MotionControlVideoExecutor(),
        "motion-segment": MotionSegmentExecutor(),
        "subtitle-layout": SubtitleLayoutExecutor(),
        "subtitle-layout-rich": RichSubtitleLayoutExecutor(),
        "subtitle-design": SubtitleDesignExecutor(),
        "video-clip-select": VideoClipSelectExecutor(),
        "video-caption-burn": VideoCaptionBurnExecutor(),
        "video-compose": VideoComposeExecutor(),
        "video-concatenate": VideoConcatenateExecutor(),
        "video-frame-apply": VideoFrameApplyExecutor(),
        "video-retime": VideoRetimeExecutor(),
        "video-split": VideoSplitExecutor(),
    },
)
