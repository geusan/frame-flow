"""Selectable models must reach the SDK, shared executor, artifacts and pricing."""
from datetime import date
from decimal import Decimal

import pytest

from app.cost_pricing import calculate
from app.experiments import resolve_model, validate_model_for_node
from app.providers import model_id_for_alias
from app.providers_generation import InputMedia
from app.providers_openai import OpenAIGenerationServices, OpenAIProviderConfig
from app.scene_search import resolve_scene_search_model
from test_openai_providers import FakeOpenAIClient


TEXT_MODELS = ["6.3-astra", "6.2-astra", "6.2-sol", "6.1-terra", "6-luna"]
IMAGE_MODELS = ["2.6-sunburst", "2.6-flare"]


def test_models_api_lists_new_models_and_preserves_existing_aliases(client):
    response = client.get("/models")
    assert response.status_code == 200
    models = {row["logical_alias"]: row for row in response.json()}
    for version in TEXT_MODELS:
        for prefix in ("openai.text", "chatgpt.local"):
            row = models[f"{prefix}.{version}"]
            assert row["exact_model_id"] == f"gpt-{version}"
            assert row["modality"] == "text"
            assert row["configured"] is False
    for version in IMAGE_MODELS:
        assert models[f"openai.image.{version}"]["exact_model_id"] == f"gpt-image-{version}"
    assert model_id_for_alias("openai.text.quality") == "gpt-5.6-terra"
    assert model_id_for_alias("openai.text.fast") == "gpt-5.6-luna"
    assert model_id_for_alias("openai.image.precise") == "gpt-image-2.5-sunburst-2026-09-08"
    assert model_id_for_alias("chatgpt.local.quality") == "gpt-5.6-terra"


@pytest.mark.parametrize("version", TEXT_MODELS)
def test_text_and_vision_requests_use_selected_exact_model(version):
    client = FakeOpenAIClient()
    service = OpenAIGenerationServices(OpenAIProviderConfig("test"), client)
    alias = f"openai.text.{version}"
    assert resolve_scene_search_model("openai", alias) == (alias, f"gpt-{version}")
    for key, contract in [("llm.assistant", 1), ("llm.assistant", 2), ("image.describe", 1), ("reference.decompose", 2)]:
        validate_model_for_node(key, alias, contract)
        assert resolve_model(alias, key, contract) == (alias, f"gpt-{version}")
    text, request_id = service.generate_text(logical_model=alias, prompt="Hello", instructions="Be concise")
    assert text and request_id == "resp_test"
    assert client.responses.last == {"model": f"gpt-{version}", "input": "Hello", "instructions": "Be concise", "store": False}
    _, _, metadata = service.generate_vision_text(
        logical_model=alias, instructions="Describe visible action",
        images=[InputMedia("source", "Image", b"image", "image/png")], detail="high", max_output_tokens=2400,
    )
    assert client.responses.last["model"] == metadata["response_model"] == f"gpt-{version}"
    assert client.responses.last["input"][0]["content"][1]["type"] == "input_image"


@pytest.mark.parametrize("version", TEXT_MODELS)
def test_live_executor_records_selected_model_and_artifact(client, monkeypatch, version):
    sdk = FakeOpenAIClient()
    service = OpenAIGenerationServices(OpenAIProviderConfig("test"), sdk)
    monkeypatch.setenv("GENERATION_PROVIDER_MODE", "live")
    monkeypatch.setattr("app.nodes.executors.text_generation.get_openai_generation_services", lambda: service)
    response = client.post("/experiments", json={
        "canvas_id": "catalog-test", "node_id": "assistant", "node_key": "llm.assistant",
        "model_alias": f"openai.text.{version}", "prompt": "Summarize this scene", "parameters": {}, "inputs": [],
    })
    assert response.status_code == 201, response.text
    result = response.json()
    assert result["status"] == "SUCCEEDED", result.get("error")
    assert result["exact_model_id"] == sdk.responses.last["model"] == f"gpt-{version}"
    assert result["execution_mode"] == "openai-live.v1"
    assert result["provider_request_id"] == "resp_test"
    artifact = client.get(f"/artifacts/{result['output_artifact_ids'][0]}").json()
    assert artifact["schema_id"] == "text.generated.v1"
    assert artifact["metadata"]["exact_model_id"] == f"gpt-{version}"


@pytest.mark.parametrize("version", IMAGE_MODELS)
@pytest.mark.parametrize("editing", [False, True])
@pytest.mark.parametrize("aspect,size", [("9:16", "1152x2048"), ("16:9", "2048x1152"), ("1:1", "1024x1024")])
def test_image_models_generate_and_edit_without_changing_aspect(version, editing, aspect, size):
    sdk = FakeOpenAIClient()
    service = OpenAIGenerationServices(OpenAIProviderConfig("test"), sdk)
    alias = f"openai.image.{version}"
    validate_model_for_node("image.generate", alias)
    images, _ = service.generate_images(
        logical_model=alias, prompt="Keep the character", count=1, aspect_ratio=aspect, quality="high",
        reference_images=[InputMedia("source", "Image", b"image", "image/png")] if editing else [],
    )
    assert images[0].startswith(b"\x89PNG")
    assert sdk.images.last["model"] == f"gpt-image-{version}"
    assert sdk.images.last["size"] == size
    assert sdk.images.last["output_format"] == "png"
    assert ("image" in sdk.images.last) is editing


@pytest.mark.parametrize("version,expected", [
    ("6.3-astra", "2.268"), ("6.2-astra", "2.268"), ("6.2-sol", "0.567"),
    ("6.1-terra", "0.2835"), ("6-luna", "0.02845"),
])
def test_current_rates_include_cached_and_written_tokens(version, expected):
    amount, snapshot, reason = calculate("openai", f"gpt-{version}", "responses", {
        "input_tokens": 200_000, "input_tokens_details": {"cached_tokens": 20_000, "cache_write_tokens": 10_000},
        "output_tokens": 20_000,
    }, {}, today=date(2026, 12, 14))
    assert amount == Decimal(expected)
    assert reason is None
    assert snapshot["retrieved_at"] == "2026-12-14"
    assert snapshot["valid_until"] == "2027-01-14"
    assert sum(Decimal(item["amount_usd"]) for item in snapshot["line_items"]) == amount


def test_long_context_rates_and_expiry_are_model_specific():
    usage = {"input_tokens": 300_000, "output_tokens": 1000}
    amount, _, reason = calculate("openai", "gpt-6.3-astra", "responses", usage, {}, today=date(2026, 12, 14))
    assert amount == Decimal("4.86") and reason is None
    for model, day in [("gpt-6.3-astra", date(2027, 1, 14)), ("gpt-5.6-terra", date(2026, 12, 14))]:
        amount, _, reason = calculate("openai", model, "responses", usage, {}, today=day)
        assert amount is None and reason == "pricing_catalog_expired"
    for context, reason in [({"service_tier": "fast"}, "service_tier_price_unavailable"), ({"custom_endpoint": True}, "custom_endpoint_price_unavailable")]:
        assert calculate("openai", "gpt-6.3-astra", "responses", usage, context, today=date(2026, 12, 14))[2] == reason


@pytest.mark.parametrize("version", IMAGE_MODELS)
def test_image_rates_preserve_unknown_cache_cost(version):
    usage = {"input_tokens_details": {"text_tokens": 10, "image_tokens": 20}, "output_tokens": 100}
    amount, _, reason = calculate("openai", f"gpt-image-{version}", "images.edit", usage, {}, today=date(2026, 12, 14))
    assert amount == Decimal("0.00321") and reason is None
    usage["input_tokens_details"]["cached_tokens"] = 5
    amount, _, reason = calculate("openai", f"gpt-image-{version}", "images.edit", usage, {}, today=date(2026, 12, 14))
    assert amount is None and reason == "image_cache_breakdown_unavailable"
