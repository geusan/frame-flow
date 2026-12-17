import asyncio
import json
import socket
import ssl
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from openai import APIConnectionError, APITimeoutError

from app import canvas_activities
from app.canvas_documents import canonicalize_canvas_document
from app.canvas_runs import NonRetryableNodeError, create_canvas_run, execute_canvas_node
from app.database import SessionLocal
from app.domain import CanvasRunRequest, ExperimentRunRequest
from app.experiments import request_fingerprint, resolve_model
from app.nodes import node_registry
from app.providers_generation import CHARACTER_SHOTS, STUDIO_CHARACTER_SHOTS, GoogleGenerationServices, InputMedia, character_shot_prompts
from app.providers_openai import OpenAIGenerationServices, OpenAIProviderConfig, StudioCharacterGenerationError
from test_openai_providers import FakeOpenAIClient


def recording_service():
    client = FakeOpenAIClient()
    calls = []
    edit = client.images.edit
    generate = client.images.generate

    def record_edit(**kwargs):
        calls.append(kwargs)
        return edit(**kwargs)

    def record_generate(**kwargs):
        calls.append(kwargs)
        return generate(**kwargs)

    client.images.edit = record_edit
    client.images.generate = record_generate
    return OpenAIGenerationServices(OpenAIProviderConfig("test"), client), calls


def test_studio_contract_keeps_v1_and_materializes_v2_defaults():
    v1 = node_registry.get("character.generate", 1)
    v2 = node_registry.get("character.generate", 2)
    golden = json.loads((Path(__file__).parent / "fixtures/node_definition_digests.v1.json").read_text())
    assert v1.definition_digest == golden["character.generate@1"]
    assert v1.ports == v2.ports
    assert "shot_style" not in v1.config_schema["properties"]
    config = node_registry.resolve_config(v2, {})
    assert config["shot_style"] == "studio"
    assert config["shot_count"] == 8
    assert config["quality"] == "high"
    assert v2.editor.kind == "generic"
    assert v2.execution.model_families == ["openai.image."]
    assert node_registry.runtime_revision(v2, config) == "character-openai.v2"
    with pytest.raises(ValueError, match="unknown"):
        node_registry.resolve_config(v2, {"unknown_setting": True})
    assert "shot_style" not in node_registry.resolve_config(v1, {"shot_style": "studio"})
    with pytest.raises(ValueError, match="one of"):
        node_registry.resolve_config(v2, {"shot_count": 7})
    payload = ExperimentRunRequest(canvas_id="canvas", node_id="character", node_key="character.generate", model_alias="openai.image.default")
    model, exact = resolve_model(payload.model_alias, payload.node_key, 1)
    assert request_fingerprint(payload, model, exact) != request_fingerprint(payload.model_copy(update={"node_contract_version": 2}), model, exact)


def test_studio_uses_all_four_references_and_generated_anchor_without_changing_v1():
    service, calls = recording_service()
    references = [InputMedia(f"ref-{i}", "Image", f"reference-{i}".encode(), "image/jpeg") for i in range(4)]
    result = service.generate_character(logical_model="openai.image.default", synopsis="First reference identity; other references only for styling.", name="Studio", shot_count=8, aspect_ratio="9:16", quality="high", reference_images=references, shot_style="studio")
    assert len(result.images) == len(calls) == 8
    assert [image.role for image in result.images] == [role for role, _ in STUDIO_CHARACTER_SHOTS]
    assert [image[1] for image in calls[0]["image"]] == [reference.data for reference in references]
    for request in calls[1:]:
        assert request["image"][0][1] == result.images[0].data
        assert [image[1] for image in request["image"][1:]] == [reference.data for reference in references]
        assert request["model"] == "gpt-image-2"
        assert request["quality"] == "high"
        assert "input_fidelity" not in request
    legacy = character_shot_prompts("Legacy", 8)
    assert [role for role, _ in legacy] == [role for role, _ in CHARACTER_SHOTS]
    assert "quiet cafe table" in legacy[2][1]
    for _, prompt in character_shot_prompts("Studio", 8, shot_style="studio"):
        assert "same seamless neutral-gray studio" in prompt
        assert "quiet cafe table" not in prompt


@pytest.mark.parametrize("temporal", [False, True])
@pytest.mark.parametrize("version,alias,via_prompt", [
    (2, "openai.image.default", False),
    (3, "openai.image.default", False),
    (3, "google.image.fast", False),
    (3, "openai.image.default", True),
    (3, "google.image.fast", True),
])
def test_studio_character_local_temporal_artifacts_and_lineage(client, monkeypatch, temporal, version, alias, via_prompt):
    service, calls = recording_service()
    def generate(**kwargs):
        calls.append(kwargs)
        return [SimpleNamespace(data=f"generated-{len(calls)}".encode(), mime_type="image/png", provider_request_id="test-google")]

    google = GoogleGenerationServices(text=None, image=SimpleNamespace(generate=generate), video=None, tts=None)
    monkeypatch.setattr("app.nodes.executors.character_generation.get_google_generation_services", lambda: google)
    monkeypatch.setenv("GENERATION_PROVIDER_MODE", "live")
    monkeypatch.setattr("app.nodes.executors.character_generation.get_openai_generation_services", lambda: service)
    monkeypatch.setattr(canvas_activities, "refresh_provider_environment", lambda: None)
    monkeypatch.setattr(canvas_activities.activity, "heartbeat", lambda *_: None)
    ids = [client.post("/artifacts/upload", files={"file": (f"ref-{i}.png", f"image-{i}".encode(), "image/png")}).json()["artifact_id"] for i in range(4)]
    nodes = [{"id": f"ref-{i}", "data": {"key": "asset.select", "contractVersion": 2, "config": {"artifact_id": artifact_id, "artifact_type": "Image"}, "outputArtifactIds": [artifact_id]}} for i, artifact_id in enumerate(ids)]
    nodes += [{"id": "studio", "data": {"key": "character.generate", "contractVersion": version, "model": alias, "provider": alias.split(".")[0], "config": {"character_name": "Studio test"}}}]
    edges = [{"id": f"edge-{i}", "source": f"ref-{i}", "target": "studio", "sourceHandle": "artifact", "targetHandle": "images", "data": {"order": i}} for i in range(4)]
    if via_prompt:
        nodes.append({"id": "prompt", "data": {"key": "prompt.input", "config": {"text": "Blue jacket"}}})
        edges[1].update(target="prompt", sourceHandle="output", targetHandle="input-Image-1")
        edges[2].update(target="prompt")
        edges.insert(1, {"id": "text", "source": "prompt", "sourceHandle": "prompt", "target": "studio", "targetHandle": "prompt"})
    saved = client.post("/canvases", json={"name": "Studio test", "document": canonicalize_canvas_document(nodes, edges)}).json()
    with SessionLocal() as db:
        run = create_canvas_run(db, CanvasRunRequest(canvas_id=saved["id"], canvas_revision=saved["revision"], target_node_id="studio"))
        db.commit()
        run_id = run.id
    result = asyncio.run(canvas_activities.execute_canvas_node_activity(run_id, "studio")) if temporal else execute_canvas_node(run_id, "studio")
    assert len(result["artifact_ids"]) == 1, result
    character = client.get(f"/artifacts/{result['artifact_ids'][0]}").json()
    assert character["type"] == "Character"
    assert character["schema_id"] == "character.v1"
    assert character["metadata"]["reference_image_artifact_ids"] == ids
    assert character["metadata"]["execution_mode"] == ("character-openai.v2" if version == 2 else "character-avatar.v3")
    assert character["metadata"]["normalized_config"]["shot_style"] == ("studio" if version == 2 else "avatar")
    assert character["metadata"]["image_roles"] == [role for role, _ in STUDIO_CHARACTER_SHOTS]
    if alias.startswith("google."):
        refs = [(f"image-{i}".encode(), "image/png") for i in range(4)]
        assert calls[0]["reference_images"] == refs
        assert all(call["reference_images"] == [(b"generated-1", "image/png"), *refs] for call in calls[1:])
    else:
        originals = [f"image-{i}".encode() for i in range(4)]
        assert [part[1] for part in calls[0]["image"]] == originals
        assert all([part[1] for part in call["image"][1:]] == originals for call in calls[1:])
    assert len(character["metadata"]["image_artifact_ids"]) == len(calls) == 8
    for image_id in character["metadata"]["image_artifact_ids"]:
        image = client.get(f"/artifacts/{image_id}").json()
        assert image["schema_id"] == "character.view.v1"
        assert image["input_artifact_ids"] == ids
        assert set(image["metadata"]["input_artifact_roles"].values()) == {"reference_image"}


def test_studio_partial_provider_failure_is_not_automatically_retryable():
    service, _ = recording_service()

    def fail(**kwargs):
        raise RuntimeError("provider unavailable")

    service.generate_images = fail
    with pytest.raises(StudioCharacterGenerationError) as caught:
        service.generate_character(logical_model="openai.image.default", synopsis="Studio", name="Studio", shot_count=8, aspect_ratio="9:16", quality="high", reference_images=[], shot_style="studio")
    assert caught.value.retryable is False
    assert "view 1/8" in str(caught.value)


@pytest.mark.parametrize("temporal", [False, True])
def test_avatar_connection_failure_reaches_canvas_with_view_and_safe_cause(client, monkeypatch, temporal):
    service, calls = recording_service()
    edit = service.client.images.edit

    def fail_third(**kwargs):
        if len(calls) < 2:
            return edit(**kwargs)
        request = httpx.Request("POST", "https://example.invalid/images?key=secret")
        raise APIConnectionError(request=request) from httpx.ReadError("secret", request=request)

    service.client.images.edit = fail_third
    monkeypatch.setenv("GENERATION_PROVIDER_MODE", "live")
    monkeypatch.setattr("app.nodes.executors.character_generation.get_openai_generation_services", lambda: service)
    monkeypatch.setattr(canvas_activities, "refresh_provider_environment", lambda: None)
    monkeypatch.setattr(canvas_activities.activity, "heartbeat", lambda *_: None)
    nodes = [{"id": "avatar", "data": {"key": "character.generate", "contractVersion": 3,
              "model": "openai.image.default", "provider": "openai", "config": {"character_name": "Test"}}}]
    saved = client.post("/canvases", json={"name": "Avatar", "document": canonicalize_canvas_document(nodes, [])}).json()
    with SessionLocal() as db:
        run_id = create_canvas_run(db, CanvasRunRequest(canvas_id=saved["id"], canvas_revision=saved["revision"])).id
    with pytest.raises(NonRetryableNodeError):
        if temporal:
            asyncio.run(canvas_activities.execute_canvas_node_activity(run_id, "avatar"))
        else:
            execute_canvas_node(run_id, "avatar")
    run = client.get(f"/canvas-runs/{run_id}").json()
    node = run["node_runs"][0]
    assert run["status"] == node["status"] == "FAILED"
    assert node["attempt_count"] == 1 and not node["output_artifact_ids"]
    assert node["error"] == node["logs"][-1] == "Studio character view 3/8 failed: OpenAI 연결 오류 (응답 수신 실패)"
    assert node["cost_summary"]["call_count"] == 3


@pytest.mark.parametrize("cause,expected", [
    (socket.gaierror(), "DNS 조회 실패"),
    (ssl.SSLCertVerificationError(), "TLS 인증서 검증 실패"),
    (httpx.ReadTimeout("secret"), "응답 대기 시간 초과"),
    (httpx.ConnectTimeout("secret"), "서버 연결 시간 초과"),
    (RuntimeError("secret"), "OpenAI 연결 오류"),
])
def test_openai_image_transport_diagnostics(cause, expected):
    service, _ = recording_service()

    def fail(**kwargs):
        request = httpx.Request("POST", "https://example.invalid/images?key=secret")
        error = APITimeoutError if isinstance(cause, httpx.TimeoutException) else APIConnectionError
        try:
            raise httpx.ConnectError("secret") from cause
        except httpx.ConnectError as transport:
            raise error(request=request) from transport

    service.client.images.generate = fail
    with pytest.raises(RuntimeError) as caught:
        service.generate_images(logical_model="openai.image.default", prompt="image", count=1,
                                aspect_ratio="9:16", quality="high", reference_images=[])
    assert expected in str(caught.value)
    assert "secret" not in str(caught.value)


def test_avatar_contract_pin_and_prompt_order():
    definition = node_registry.get("character.generate", 3)
    previous = node_registry.get("character.generate", 2)
    assert definition.ports == previous.ports
    assert definition.execution.model_families == ["google.image.", "openai.image."]
    config = node_registry.resolve_config(definition, {})
    assert config["shot_count"] == 8 and config["shot_style"] == "avatar"
    assert node_registry.runtime_revision(definition, config) == "character-avatar.v3"
    with pytest.raises(ValueError):
        node_registry.resolve_config(definition, {"shot_style": "studio"})
    payload = ExperimentRunRequest(canvas_id="avatar", node_id="avatar", node_key="character.generate",
                                   node_contract_version=3, prompt="blue coat", model_alias="openai.image.default")
    alias, exact = resolve_model(payload.model_alias, payload.node_key, 3)
    original = request_fingerprint(payload, alias, exact)
    for change in ({"node_contract_version": 2}, {"prompt": "green coat"}, {"parameters": {"shot_count": 4}}):
        assert request_fingerprint(payload.model_copy(update=change), alias, exact) != original
    shots = character_shot_prompts("blue coat", 8, shot_style="avatar")
    assert [role for role, _ in shots] == [role for role, _ in STUDIO_CHARACTER_SHOTS]
    assert all("blue coat" in prompt and "original medium" in prompt for _, prompt in shots)


def test_google_avatar_partial_failure_not_retryable():
    def generate(**kwargs):
        if kwargs["seed"] == 11:
            raise RuntimeError("failed after baseline")
        return [SimpleNamespace(data=b"baseline", mime_type="image/png", provider_request_id="test")]
    service = GoogleGenerationServices(text=None, image=SimpleNamespace(generate=generate), video=None, tts=None)
    with pytest.raises(StudioCharacterGenerationError, match="2/8") as caught:
        service.generate_character(logical_model="google.image.fast", synopsis="ink", name="Ink", shot_count=8,
                                   aspect_ratio="9:16", seed=10, reference_images=[], shot_style="avatar")
    assert not caught.value.retryable


def test_avatar_fixture_creates_a_library_character_with_the_declared_schema(client):
    source_id = client.post("/artifacts/upload", files={"file": ("ref.png", b"image", "image/png")}).json()["artifact_id"]
    payload = {
        "canvas_id": "new_avatar", "node_id": "avatar", "node_key": "character.generate",
        "node_contract_version": 3, "model_alias": "google.image.fast", "prompt": "파란 재킷",
        "parameters": {"character_name": "하린"},
        "inputs": [{"type": "Image", "artifact_ids": [source_id]}],
    }
    response = client.post("/experiments", json=payload)
    assert response.status_code == 201
    run = response.json()
    assert run["status"] == "SUCCEEDED", run.get("error")
    character_id = run["output"]["characterId"]
    character = client.get(f"/artifacts/{character_id}").json()
    assert character["schema_id"] == node_registry.get("character.generate", 3).artifact_contract.schema_id
    assert character["metadata"]["reference_image_artifact_ids"] == [source_id]
    listing = next(item for item in client.get("/characters").json() if item["id"] == character_id)
    assert listing["name"] == "하린" and listing["image_count"] == 8
    assert [item["role"] for item in listing["images"]] == [role for role, _ in STUDIO_CHARACTER_SHOTS]
    assert listing["reference_images"][0]["artifact_id"] == source_id
