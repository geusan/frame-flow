import asyncio
import subprocess
from dataclasses import replace

import pytest
from test_practice_nodes import Store, ctx

from app import canvas_activities
from app.canvas_runs import create_canvas_run, execute_canvas_node
from app.database import SessionLocal
from app.domain import (
    ExperimentRunRequest,
    WorkflowPublishRequest,
    WorkflowVersionRunRequest,
)
from app.experiments import request_fingerprint
from app.nodes import node_registry
from app.nodes.executors import portrait_edit
from app.nodes.executors.media_tools import probe_media
from app.workflow_authoring import WorkflowAuthoringSpec, create_workflow_draft
from app.workflow_definitions import (
    publish_workflow_version,
    resolve_workflow_execution,
)


def test_portrait_contracts():
    for key, field, invalid, alternate in [
        ("video.excerpt", "duration_ms", 99, 500),
        ("video.reframe", "zoom", 0, 1.1),
        ("image.text_region", "outline", 18, 4),
    ]:
        version = 2 if key.startswith("image") else 1
        definition = node_registry.get(key, version)
        assert definition.editor.kind == "generic"
        assert definition.config_schema["properties"][field]["x-workflow-input"][
            "enabled"
        ]
        with pytest.raises(ValueError):
            node_registry.resolve_config(definition, {field: invalid})
        request = ExperimentRunRequest(
            canvas_id="c",
            node_id="n",
            node_key=key,
            node_contract_version=version,
            model_alias=definition.execution.model_alias,
            parameters={},
            inputs=[],
        )

        def fingerprint(values, request=request):
            return request_fingerprint(
                request.model_copy(update={"parameters": values}),
                request.model_alias,
                "local",
            )

        assert fingerprint({}) == fingerprint(
            node_registry.resolve_config(definition, {})
        )
        assert fingerprint({}) != fingerprint({field: alternate})
    with pytest.raises(ValueError):
        node_registry.resolve_config(
            node_registry.get("image.text_region", 1), {"outline": 4}
        )
    store = Store()
    old = ctx("image.text_region", store)
    new = replace(old, definition=node_registry.get("image.text_region", 2))
    for context, params in [(old, {}), (new, {}), (new, {"outline": 5})]:
        node_registry.execute(context, dict(content="Test", **params), [])
    assert store.writes[0].content == store.writes[1].content != store.writes[2].content
    assert (
        not portrait_edit.SegmentError.retryable
        and portrait_edit.VideoRenderError.retryable
    )


def upload_video(client, path, sound=True):
    args = [
        "ffmpeg",
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=s=320x180:r=24:d=1.5",
    ]
    if sound:
        args.extend(["-f", "lavfi", "-i", "sine=d=1.5", "-c:a", "aac"])
    subprocess.run([*args, "-c:v", "libx264", str(path)], check=True)
    return client.post(
        "/artifacts/upload", files={"file": (path.name, path.read_bytes(), "video/mp4")}
    ).json()["artifact_id"]


@pytest.mark.parametrize("temporal", [False, True])
def test_portrait_local_and_activity(client, tmp_path, monkeypatch, temporal):
    monkeypatch.setattr(canvas_activities, "refresh_provider_environment", lambda: None)
    monkeypatch.setattr(canvas_activities.activity, "heartbeat", lambda *_: None)
    aid = upload_video(client, tmp_path / "test.mp4", temporal)
    spec = WorkflowAuthoringSpec.model_validate(
        {
            "name": "test",
            "nodes": [
                {
                    "ref": "src",
                    "type_key": "asset.select",
                    "config": {"artifact_id": aid, "artifact_type": "Video"},
                },
                {
                    "ref": "cut",
                    "type_key": "video.excerpt",
                    "config": {"start_ms": 500, "duration_ms": 500},
                },
                {"ref": "frame", "type_key": "video.reframe", "config": {"zoom": 1.3}},
                {
                    "ref": "line",
                    "type_key": "image.text_region",
                    "contract_version": 2,
                    "config": {"outline": 4, "content": "Test"},
                },
                {"ref": "mix", "type_key": "video.overlay_layers"},
            ],
            "edges": [
                {"source": {"node": a, "port": b}, "target": {"node": c, "port": d}}
                for a, b, c, d in [
                    ("src", "artifact", "cut", "video"),
                    ("cut", "video", "frame", "video"),
                    ("line", "layer", "mix", "layers"),
                    ("frame", "video", "mix", "background"),
                ]
            ],
            "outputs": [
                {
                    "key": "video",
                    "label": "Portrait",
                    "node": "mix",
                    "port": "video",
                    "primary": True,
                }
            ],
        }
    )
    with SessionLocal() as db:
        workflow, draft, _ = create_workflow_draft(db, spec)
        version, _ = publish_workflow_version(
            db,
            workflow.id,
            WorkflowPublishRequest(expected_canvas_revision=draft.revision),
        )
        payload, _, _ = resolve_workflow_execution(
            db, workflow, version, WorkflowVersionRunRequest()
        )
        run = create_canvas_run(db, payload)
    for key in ("cut", "frame", "line", "mix"):
        result = (
            asyncio.run(canvas_activities.execute_canvas_node_activity(run.id, key))
            if temporal
            else execute_canvas_node(run.id, key)
        )
        artifact = result["artifact_ids"][0]
        if key == "cut":
            meta = client.get("/artifacts/" + artifact).json()["metadata"]
            assert meta["input_artifact_roles"] == {aid: "source_video"}
            assert meta["renderer_revision"].startswith("video-excerpt.v1+ffmpeg:")
    path = tmp_path / "result.mp4"
    path.write_bytes(client.get(f"/artifacts/{artifact}/content").content)
    streams = probe_media(path)["streams"]
    assert [s["codec_type"] for s in streams] == (
        ["video", "audio"] if temporal else ["video"]
    )
    assert (streams[0]["width"], streams[0]["height"], streams[0]["nb_frames"]) == (
        1080,
        1920,
        "12",
    )
