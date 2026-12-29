"""Compile reusable, typed edit templates. No model-generated code, graph or artifact ids."""

from sqlalchemy import select

from ..database import CanvasRecord, WorkflowDefinitionRecord, WorkflowVersionRecord
from ..domain import WorkflowPublishRequest
from ..nodes import node_registry
from ..workflow_authoring import (
    WorkflowAuthoringSpec,
    create_workflow_draft,
    prepare_workflow_draft,
    update_workflow_draft,
)
from ..workflow_definitions import publish_workflow_version
from .story import DirectionError


def edit_template(name, episode, materials, fonts):
    nodes, edges, inputs, bindings, values = [], [], [], [], {}

    def node(ref, key, version, constants, **fields):
        definition = node_registry.get(key, version)
        nodes.append(
            {
                "ref": ref,
                "type_key": key,
                "contract_version": version,
                "config": constants,
            }
        )
        for field, value in fields.items():
            prop = definition.config_schema["properties"][field]
            kind = prop["x-workflow-input"]["type"]
            token = f"{ref}_{field}"
            validation = {k: prop[k] for k in ("minimum", "maximum") if k in prop}
            if kind == "artifact":
                validation["artifact_types"] = ["Video"]
            inputs.append(
                {
                    "key": token,
                    "type": kind,
                    "label": f"{ref} · {prop['title']}",
                    "required": True,
                    "validation": validation,
                }
            )
            bindings.append({"node": ref, "field": field, "input_key": token})
            values[token] = value

    def wire(a, b, target="video", source="video"):
        edges.append(
            {
                "source": {"node": a, "port": source},
                "target": {"node": b, "port": target},
            }
        )

    for i, scene in enumerate(episode.scenes):
        src, cut, frame, line, layer = [
            f"{prefix}{i}" for prefix in ("src", "cut", "frame", "line", "layer")
        ]
        look = scene.look
        node(
            src,
            "asset.select",
            2,
            {"artifact_type": "Video"},
            artifact_id=materials[scene.source],
        )
        node(
            cut,
            "video.excerpt",
            1,
            {},
            start_ms=scene.start_ms,
            duration_ms=scene.duration,
        )
        node(frame, "video.reframe", 1, {}, zoom=look.zoom, focus_x=look.focus_x)
        node(
            line,
            "image.text_region",
            2,
            {"height": 180, "font_artifact_id": fonts[i]},
            content=scene.caption,
            visible=bool(scene.caption),
            color=look.color,
            outline=look.outline,
            font_size=look.font_size,
            center_y=look.center_y,
        )
        node(layer, "video.overlay_layers", 1, {})
        wire(src, cut, source="artifact")
        wire(cut, frame)
        wire(frame, layer, "background")
        wire(line, layer, "layers", "layer")
        wire(layer, "final", "videos")
    node("final", "video.edit", 1, {"target_duration_seconds": 180})
    spec = WorkflowAuthoringSpec(
        name=f"{name} · 자동 편집",
        tags=["director"],
        nodes=nodes,
        edges=edges,
        inputs=inputs,
        bindings=bindings,
        outputs=[
            {
                "key": "portrait",
                "label": "완성본",
                "node": "final",
                "port": "video",
                "primary": True,
            }
        ],
    )
    return spec, values


def template_version(db, project, spec):
    """One generated draft per project. Never overwrite a hand-edited draft."""
    prepared = prepare_workflow_draft(db, spec)
    if project.workflow_id:
        workflow = db.get(WorkflowDefinitionRecord, project.workflow_id)
        if not workflow or workflow.status != "ACTIVE":
            raise DirectionError("프로젝트의 워크플로우를 활성화하세요.")
        existing = db.scalar(
            select(WorkflowVersionRecord).where(
                WorkflowVersionRecord.workflow_definition_id == workflow.id,
                WorkflowVersionRecord.content_hash == prepared.compiled.content_hash,
            )
        )
        if existing:
            return existing
        latest = db.get(WorkflowVersionRecord, workflow.current_version_id)
        draft = db.scalar(
            select(CanvasRecord)
            .where(CanvasRecord.id == workflow.draft_canvas_id)
            .with_for_update()
        )
        if (
            not draft
            or not latest
            or latest.published_by != "project-director"
            or latest.source_canvas_id != draft.id
            or latest.source_canvas_revision != draft.revision
        ):
            raise DirectionError(
                "직접 편집한 초안을 보호하기 위해 자동 편집을 중단했습니다."
            )
        _, draft, _, _ = update_workflow_draft(
            db,
            workflow_id=workflow.id,
            expected_revision=draft.revision,
            spec=spec,
            actor_id="project-director",
        )
    else:
        workflow, draft, _ = create_workflow_draft(
            db, spec, actor_id="project-director"
        )
        project.workflow_id = workflow.id
    version, _ = publish_workflow_version(
        db,
        workflow.id,
        WorkflowPublishRequest(
            expected_canvas_revision=draft.revision,
            published_by="project-director",
            release_notes="자동 편집용 구간 구성. 편별 소재와 연출은 실행 입력에 보관합니다.",
        ),
    )
    return version
