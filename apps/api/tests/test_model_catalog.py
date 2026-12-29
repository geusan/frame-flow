from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select

from app.cost_pricing import calculate
from app.database import ModelCatalogRecord, ModelCatalogSeedRecord, SessionLocal
from app.model_catalog import ensure_model_catalog, sync_openai_models
from app.providers import model_id_for_alias
from app.providers_openai import OpenAIGenerationServices, OpenAIProviderConfig
from app.scene_search import resolve_scene_search_model
from test_openai_providers import FakeOpenAIClient


def test_fixture_loads_once_and_does_not_overwrite_database(client):
    with SessionLocal() as db:
        initial = db.scalar(select(func.count()).select_from(ModelCatalogRecord))
        row = db.get(ModelCatalogRecord, "openai.text.6.2-sol")
        row.enabled = False
        row.pricing = {"operator": "edited"}
        db.commit()
        ensure_model_catalog(db)
        ensure_model_catalog(db)
        db.refresh(row)
        assert not row.enabled and row.pricing == {"operator": "edited"}
        assert db.scalar(select(func.count()).select_from(ModelCatalogRecord)) == initial
        assert set(db.scalars(select(ModelCatalogSeedRecord.key))) == {"initial-models.v1", "timed-narration.v1", "google-nano-banana.v1"}
        narration = db.get(ModelCatalogRecord, "elevenlabs.audio.narration")
        assert narration.exact_model_id == "eleven_multilingual_v2"
        assert narration.provider_key == "elevenlabs"


def test_new_database_model_is_usable_without_restart_or_fixture_edit(client, monkeypatch):
    sdk = FakeOpenAIClient()
    service = OpenAIGenerationServices(OpenAIProviderConfig("test"), sdk)
    monkeypatch.setenv("GENERATION_PROVIDER_MODE", "live")
    monkeypatch.setattr("app.nodes.executors.text_generation.get_openai_generation_services", lambda: service)
    model = {"logical_alias": "openai.text.future-test", "exact_model_id": "gpt-future-test", "provider_key": "openai", "modality": "text"}
    assert model_id_for_alias(model["logical_alias"]) is None
    saved = client.post("/models", json=model)
    assert saved.status_code == 201, saved.text
    assert saved.json()["source"] == "manual"
    assert resolve_scene_search_model("openai", model["logical_alias"]) == (model["logical_alias"], model["exact_model_id"])
    response = client.post("/experiments", json={
        "canvas_id": "db-catalog", "node_id": "assistant", "node_key": "llm.assistant",
        "model_alias": model["logical_alias"], "prompt": "A concise scene description", "parameters": {}, "inputs": [],
    })
    assert response.status_code == 201, response.text
    run = response.json()
    assert run["status"] == "SUCCEEDED", run.get("error")
    assert run["exact_model_id"] == sdk.responses.last["model"] == model["exact_model_id"]
    assert run["cost_summary"]["amount_usd"] is None
    assert client.patch(f"/models/{model['logical_alias']}", json={"enabled": False}).status_code == 200
    assert model_id_for_alias(model["logical_alias"]) is None
    assert client.post("/models", json={**model, "exact_model_id": "replacement"}).status_code == 422
    artifact = client.get(f"/artifacts/{run['output_artifact_ids'][0]}").json()
    assert artifact["metadata"]["exact_model_id"] == model["exact_model_id"]
    assert client.patch(f"/models/{model['logical_alias']}", json={"enabled": True}).status_code == 200
    assert model_id_for_alias(model["logical_alias"]) == model["exact_model_id"]


def test_sync_is_additive_preserves_disabled_rows_and_rejects_specialized_models(client):
    with SessionLocal() as db:
        existing = db.get(ModelCatalogRecord, "openai.text.6.2-sol")
        existing.enabled = False
        original_price = dict(existing.pricing)
        db.commit()
        ids = ["gpt-6.2-sol", "gpt-6.9-sol", "gpt-image-2.9-sunburst", "gpt-6.9-codex", "gpt-live-2", "gpt-6.9-audio", "unknown-model"]
        result = sync_openai_models(db, ids)
        db.commit()
        assert set(result["added"]) == {"openai.text.6.9-sol", "openai.image.2.9-sunburst"}
        assert len(result["skipped"]) == 4
        assert sync_openai_models(db, ids)["added"] == []
        db.commit()
        db.refresh(existing)
        assert not existing.enabled and existing.pricing == original_price
        assert db.get(ModelCatalogRecord, "openai.text.6.3-astra") is not None
    assert model_id_for_alias("openai.text.6.9-sol") == "gpt-6.9-sol"
    sdk = FakeOpenAIClient()
    service = OpenAIGenerationServices(OpenAIProviderConfig("test"), sdk)
    service.generate_images(logical_model="openai.image.2.9-sunburst", prompt="A scene", count=1, aspect_ratio="16:9", quality="high", reference_images=[])
    assert sdk.images.last["model"] == "gpt-image-2.9-sunburst"
    assert sdk.images.last["size"] == "2048x1152"
    assert calculate("openai", "gpt-6.9-sol", "responses", {"input_tokens": 1, "output_tokens": 1}, {}, today=date(2026, 12, 14))[2] == "model_price_unavailable"


def test_sync_endpoint_uses_configured_provider_and_commits(client, monkeypatch):
    monkeypatch.setenv("OPENAI_API_KEY", "")
    assert client.post("/models/sync/openai").status_code == 422
    assert client.put("/settings/providers/openai", json={"enabled": True, "auth_method": "api_key", "values": {"api_key": "test"}}).status_code == 200
    sdk = SimpleNamespace()
    sdk.with_options = lambda **_: sdk
    sdk.models = SimpleNamespace(list=lambda: [SimpleNamespace(id="gpt-6.8-terra")])
    monkeypatch.setattr("app.providers_openai.get_openai_generation_services", lambda: SimpleNamespace(client=sdk))
    response = client.post("/models/sync/openai")
    assert response.status_code == 200, response.text
    assert response.json()["added"] == ["openai.text.6.8-terra"]
    assert model_id_for_alias("openai.text.6.8-terra") == "gpt-6.8-terra"


def test_database_prices_are_used_without_code_or_restart(client):
    with SessionLocal() as db:
        db.add(ModelCatalogRecord(logical_alias="openai.text.price-test", exact_model_id="gpt-price-test", provider_key="openai", modality="text", pricing={
            "kind": "text", "rates": ["1", "0.1", "1.25", "5"], "long_context": True,
            "version": "verified-test", "source": "https://developers.openai.com/api/docs/pricing",
            "retrieved_at": "2026-12-14", "valid_until": "2027-01-14",
        }))
        db.commit()
    amount, snapshot, reason = calculate("openai", "gpt-price-test", "responses", {"input_tokens": 1000, "output_tokens": 100}, {}, today=date(2026, 12, 14))
    assert amount == Decimal("0.0015") and reason is None
    assert snapshot["version"] == "verified-test"


@pytest.mark.parametrize("version", ["2.6-sunburst", "2.6-flare"])
def test_image_editor_request_uses_registered_contract_and_input_lineage(client, monkeypatch, version):
    uploaded = client.post("/artifacts/upload", files={"file": ("source.png", b"\x89PNG\r\n\x1a\nsource", "image/png")}).json()
    sdk = FakeOpenAIClient()
    service = OpenAIGenerationServices(OpenAIProviderConfig("test"), sdk)
    monkeypatch.setenv("GENERATION_PROVIDER_MODE", "live")
    monkeypatch.setattr("app.nodes.executors.image_generation.get_openai_generation_services", lambda: service)
    response = client.post("/experiments", json={
        "canvas_id": "asset-image-editor", "node_id": "image-editor", "node_key": "image.generate",
        "model_alias": f"openai.image.{version}", "prompt": "Edit the lighting", "parameters": {"provider": "openai", "aspect_ratio": "9:16", "output_count": 1},
        "inputs": [{"type": "Image", "artifact_id": uploaded["artifact_id"], "role": "source_image"}],
    })
    assert response.status_code == 201, response.text
    run = response.json()
    assert run["status"] == "SUCCEEDED", run.get("error")
    assert sdk.images.last["image"][0][1].endswith(b"source")
    artifact = client.get(f"/artifacts/{run['output_artifact_ids'][0]}").json()
    assert artifact["input_artifact_ids"] == [uploaded["artifact_id"]]


def test_google_image_catalog_upgrade_is_additive_and_reports_global_region(client):
    latest = "google.image.nano-banana-3"
    previous = "google.image.nano-banana-2.1"
    with SessionLocal() as db:
        db.delete(db.get(ModelCatalogSeedRecord, "google-nano-banana.v1"))
        db.delete(db.get(ModelCatalogRecord, latest))
        existing = db.get(ModelCatalogRecord, previous)
        existing.enabled = False
        existing.pricing = {"operator": "unchanged"}
        db.commit()
        ensure_model_catalog(db)
        db.refresh(existing)
        assert existing.enabled is False and existing.pricing == {"operator": "unchanged"}
        assert db.get(ModelCatalogRecord, latest).exact_model_id == "gemini-nano-banana-3"
        db.delete(db.get(ModelCatalogRecord, previous))
        db.commit()
        ensure_model_catalog(db)
        assert db.get(ModelCatalogRecord, previous) is None
    models = {row["logical_alias"]: row for row in client.get("/models").json()}
    assert models[latest]["region"] == "global"
    assert models[latest]["modality"] == "image"
    assert models["google.image.fast"]["exact_model_id"] == "gemini-3.1-flash-image"


def test_vertex_availability_follows_region_without_overwriting_catalog(client):
    from app.database import ProviderSettingRecord
    from app.experiments import resolve_model
    from app.providers import ALL_MODEL_REGISTRY

    def set_location(location):
        with SessionLocal() as db:
            google = db.get(ProviderSettingRecord, "provider_google")
            google.enabled = True
            google.configuration = {**google.configuration, "location": location}
            db.commit()
        return {row["logical_alias"]: row for row in client.get("/models").json()}

    alias = "google.image.fast"
    duplicate = "google.image.another"
    set_location("us-central1")
    registered = client.post("/models", json={
        "logical_alias": duplicate, "provider_key": "google",
        "modality": "image", "exact_model_id": "gemini-3.1-flash-image",
    })
    assert registered.status_code == 201 and not registered.json()["enabled"]
    models = set_location("us-central1")
    for blocked in (alias, duplicate, "google.image.quality", "google.image.edit.fast", "google.text.fast", "google.text.3.6-flash"):
        assert models[blocked]["status"] == "disabled"
        assert models[blocked]["enabled"] is False
        assert "us-central1" in models[blocked]["unavailable_reason"]
        assert model_id_for_alias(blocked) is None
    assert alias not in ALL_MODEL_REGISTRY.snapshot()
    assert client.patch(f"/models/{alias}", json={"enabled": True}).status_code == 422
    for shorthand in (alias, "image.fast"):
        with pytest.raises(ValueError, match="us-central1"):
            resolve_model(shorthand, "image.generate")
    assert models["google.image.nano-banana-3"]["enabled"]
    assert models["google.image.nano-banana-3"]["region"] == "global"
    assert model_id_for_alias("google.image.nano-banana-3") == "gemini-nano-banana-3"
    assert models["google.video.fast"]["enabled"]
    assert models["google.tts.fast"]["enabled"]
    assert client.patch(f"/models/{duplicate}", json={"enabled": False}).status_code == 200
    for location in ("us", "eu", "global"):
        models = set_location(location)
        assert models[alias]["enabled"] and not models[alias]["unavailable_reason"]
        assert model_id_for_alias(alias) == "gemini-3.1-flash-image"
        assert not models[duplicate]["enabled"] and model_id_for_alias(duplicate) is None
        assert models["google.image.quality"]["enabled"] == (location == "global")
        for retired in ("google.text.2.5-flash", "google.text.2.5-flash-lite"):
            assert not models[retired]["enabled"]
            assert "지원이 종료" in models[retired]["unavailable_reason"]
            assert model_id_for_alias(retired) is None


def test_disabled_models_rejected_before_dispatch_including_fixed_and_configured_aliases(client):
    from app.experiments import resolve_model

    for alias in ("google.image.fast", "elevenlabs.audio.narration", "tripo.3d.h3.1"):
        assert client.patch(f"/models/{alias}", json={"enabled": False}).status_code == 200
    with pytest.raises(ValueError, match="비활성화"):
        resolve_model("elevenlabs.audio.narration", "audio.narrate")
    with pytest.raises(ValueError, match="비활성화"):
        resolve_model("tripo.3d.p1", "character.image_to_3d", 3, parameters={"model_alias": "tripo.3d.h3.1"})
    result = client.post("/experiments", json={
        "canvas_id": "disabled", "node_id": "image", "node_key": "image.generate", "prompt": "test",
        "model_alias": "image.fast", "parameters": {}, "inputs": [],
    })
    assert result.status_code == 422 and "비활성화" in result.text
    with SessionLocal() as db:
        db.get(ModelCatalogRecord, "tripo.3d.h3.1").enabled = True
        db.get(ModelCatalogRecord, "elevenlabs.audio.narration").enabled = True
        db.get(ModelCatalogRecord, "google.image.fast").enabled = True
        db.commit()


def test_queued_step_rechecks_model_and_ignores_other_disabled_branches(client):
    from app.canvas_runs import NonRetryableNodeError, create_canvas_run, execute_canvas_node
    from app.database import CanvasRunRecord, ExperimentRunRecord
    from app.domain import CanvasRunRequest, NodeStatus

    def image_node(node_id, alias):
        return {"id": node_id, "data": {"key": "image.generate", "model": alias, "configText": "Test scene"}}

    request = CanvasRunRequest(
        canvas_id="queued", target_node_id="target",
        nodes=[image_node("target", "google.image.fast"), image_node("other", "openai.image.default")],
    )
    assert client.patch("/models/openai.image.default", json={"enabled": False}).status_code == 200
    with SessionLocal() as db:
        run_id = create_canvas_run(db, request).id
    assert client.patch("/models/google.image.fast", json={"enabled": False}).status_code == 200
    with pytest.raises(NonRetryableNodeError, match="비활성화"):
        execute_canvas_node(run_id, "target")
    with SessionLocal() as db:
        run = db.get(CanvasRunRecord, run_id)
        assert run.status == NodeStatus.FAILED
        target = next(node for node in run.node_runs if node.canvas_node_id == "target")
        assert target.status == NodeStatus.FAILED and target.attempt_count == 1
        assert db.scalar(select(func.count()).select_from(ExperimentRunRecord)) == 0
    for alias in ("google.image.fast", "openai.image.default"):
        assert client.patch(f"/models/{alias}", json={"enabled": True}).status_code == 200
