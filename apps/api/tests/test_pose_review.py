import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import jsonschema
import pytest
from openai import APIStatusError
from temporalio.testing import ActivityEnvironment

from app import canvas_activities
from app.canvas_documents import canonicalize_canvas_document
from app.canvas_runs import canvas_single_attempt_node_ids, create_canvas_run, execute_canvas_node
from app.database import SessionLocal
from app.domain import CanvasRunRequest, ExperimentRunRequest
from app.experiments import request_fingerprint, resolve_model, run_experiment
from app.nodes import node_registry
from test_image_description import edge, node, png, upload

PORTS = ["result", "pose", "appearance"]
REPORT = "종합 판정 — 추가 확인\n눈 아래 점 | 안경테에 가려져 확대 자료 필요 | 판단 불가"


def payload(ids):
    return ExperimentRunRequest(
        canvas_id="pose", node_id="review", node_key="image.pose_review",
        model_alias="openai.chat.latest",
        inputs=[{"target_port": key, "artifact_ids": [aid], "type": "Image"} for key, aid in zip(PORTS, ids)],
    )


def test_review_contract_and_cache_identity():
    definition = node_registry.get("image.pose_review", 1)
    assert [p.key for p in definition.ports.inputs] == PORTS
    assert all(p.type == "media.image.v1" and p.required and not p.multiple for p in definition.ports.inputs)
    assert definition.ports.outputs[0].type == "data.text.v1"
    assert canvas_single_attempt_node_ids([node("review", "image.pose_review")]) == ["review"]
    config = node_registry.resolve_config(definition, {})
    assert config["image_detail"] == "high" and "판단 불가" in config["instructions"]
    assert definition.config_schema["properties"]["instructions"]["x-workflow-input"]["enabled"]
    for invalid in [{"instructions": ""}, {"max_output_tokens": 100}, {"image_detail": "exact"}, {"secret": 1}]:
        with pytest.raises(ValueError):
            node_registry.resolve_config(definition, invalid)
    p = payload(["a", "b", "c"])
    model = resolve_model(p.model_alias, p.node_key, 1)
    digest = request_fingerprint(p, *model)
    assert digest == request_fingerprint(p.model_copy(update={"parameters": config}), *model)
    assert digest != request_fingerprint(payload(["a", "c", "b"]), *model)
    assert digest != request_fingerprint(p.model_copy(update={"parameters": {"instructions": "접촉 확인"}}), *model)


@pytest.mark.parametrize("temporal", [False, True])
def test_pose_review_local_temporal_and_lineage(client, monkeypatch, temporal):
    monkeypatch.setenv("GENERATION_PROVIDER_MODE", "live")
    colors = ["red", "green", "blue"]
    ids = [upload(client, color) for color in colors]
    calls = []

    def vision(**kwargs):
        calls.append(kwargs)
        return REPORT, "pose-request", {"usage": {"input_tokens": 42}, "response_model": "test-vision"}

    monkeypatch.setattr("app.nodes.executors.image_description.get_openai_generation_services",
                        lambda: SimpleNamespace(generate_vision_text=vision))
    nodes = [node(key, "asset.select", {"artifact_id": aid, "artifact_type": "Image"}, version=2)
             for key, aid in zip(PORTS, ids)]
    nodes.append(node("review", "image.pose_review", {"instructions": "왼쪽 눈 아래 점 확인"}))
    edges = [edge(key, key, "review", "artifact", key) for key in reversed(PORTS)]
    response = client.post("/canvases", json={"name": "Review", "document": canonicalize_canvas_document(nodes, edges)})
    assert response.status_code == 201, response.text
    canvas = response.json()
    with SessionLocal() as db:
        run_id = create_canvas_run(db, CanvasRunRequest(canvas_id=canvas["id"], canvas_revision=canvas["revision"],
                                                        target_node_id="review")).id
    result = (asyncio.run(ActivityEnvironment().run(canvas_activities.execute_canvas_node_activity, run_id, "review"))
              if temporal else execute_canvas_node(run_id, "review"))
    assert len(calls) == 1
    assert [m.data for m in calls[0]["images"]] == [png(c) for c in colors]
    assert calls[0]["instructions"].endswith("왼쪽 눈 아래 점 확인")
    assert calls[0]["detail"] == "high" and calls[0]["max_output_tokens"] == 3600
    artifact = client.get("/artifacts/" + result["artifact_ids"][0]).json()
    assert artifact["type"] == "Text" and artifact["schema_id"] == "text.pose_review.v1"
    assert artifact["input_artifact_ids"] == ids
    meta = artifact["metadata"]
    assert meta["input_artifact_roles"] == dict(zip(ids, ["reviewed_image", "pose_reference", "appearance_reference"]))
    assert meta["definition_digest"] == node_registry.get("image.pose_review", 1).definition_digest
    assert meta["executor_revision"] == "image-pose-review.v1:live"
    assert meta["exact_model_id"] and meta["normalized_config"]["instructions"] == "왼쪽 눈 아래 점 확인"
    report = client.get("/artifacts/" + artifact["id"] + "/content").text
    assert report == REPORT
    jsonschema.validate(report, json.loads((Path(__file__).parents[3]/"packages/schemas/text.pose_review.v1.schema.json").read_text()))
    assert execute_canvas_node(run_id, "review")["artifact_ids"] == result["artifact_ids"] and len(calls) == 1


def test_review_rejects_invalid_sources_and_has_fixture_parity(client):
    ids = [upload(client, color) for color in ["red", "green", "blue"]]
    invalid = client.post("/artifacts/upload", files={"file": ("bad.png", b"bad", "image/png")}).json()["artifact_id"]
    with SessionLocal() as db:
        good = run_experiment(db, payload(ids))
        assert good.status == "SUCCEEDED" and good.output_payload["kind"] == "text"
        assert good.execution_mode == "image-pose-review.v1:fixture"
        assert run_experiment(db, payload(ids)).cache_hit
        for bad in [payload(ids[:2]), payload([*ids[:2], ids[0]]), payload([*ids[:2], invalid]),
                    payload(ids).model_copy(update={"parameters": {"instructions": " "}}),
                    payload(ids).model_copy(update={"inputs": payload(ids).inputs * 2})]:
            failure = run_experiment(db, bad)
            assert failure.status == "FAILED" and failure._failure_retryable is False


@pytest.mark.parametrize("status,retryable", [(400, False), (429, True)])
def test_review_http_errors(client, monkeypatch, status, retryable):
    monkeypatch.setenv("GENERATION_PROVIDER_MODE", "live")

    def fail(**kwargs):
        response = httpx.Response(status, request=httpx.Request("POST", "https://api.openai.com/v1/responses"))
        raise APIStatusError("provider error", response=response, body=None)

    monkeypatch.setattr("app.nodes.executors.image_description.get_openai_generation_services",
                        lambda: SimpleNamespace(generate_vision_text=fail))
    ids = [upload(client, color) for color in ["red", "green", "blue"]]
    with SessionLocal() as db:
        failure = run_experiment(db, payload(ids))
        assert failure.status == "FAILED" and failure._failure_retryable is retryable
