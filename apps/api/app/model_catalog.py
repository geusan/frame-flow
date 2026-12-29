"""Persistent provider catalog shared by API, MCP and Temporal workers."""
from __future__ import annotations

import json
import re
from collections.abc import Iterator, Mapping
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .database import ModelCatalogRecord, ModelCatalogSeedRecord, ProviderSettingRecord, SessionLocal


# Verified Vertex endpoints, 2026-12-20. Match the exact ID so aliases for
# the same model share restrictions. Unknown models retain their catalog policy.
# https://docs.cloud.google.com/gemini/platform/models/model-versions
# https://docs.cloud.google.com/gemini/platform/models/gemini/3-1-flash-image
_RETIRED_VERTEX_MODELS = {
    "gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro",
    "gemini-3.1-flash-image-preview", "gemini-3-pro-image-preview",
}
_MULTI_REGION = ("global", "us", "eu")
_VERTEX_LOCATIONS = {
    "gemini-3.1-flash-image": _MULTI_REGION,
    "gemini-3.1-flash-lite-image": ("global",),
    "gemini-3-pro-image": ("global",),
    "gemini-3.1-pro-preview": ("global",),
    "gemini-3.1-flash-lite": _MULTI_REGION,
    "gemini-3.6-flash": _MULTI_REGION,
    "gemini-3.5-flash-lite": (*_MULTI_REGION, "asia-south1"),
    "gemini-3.5-flash": (
        *_MULTI_REGION, "northamerica-northeast1", "europe-west2", "europe-west3",
        "asia-northeast1", "asia-south1", "asia-southeast1", "australia-southeast1",
    ),
}


def vertex_unavailable_reason(model_id: str, location: str | None) -> str | None:
    if model_id in _RETIRED_VERTEX_MODELS:
        return "Vertex AI에서 지원이 종료된 모델입니다."
    locations = _VERTEX_LOCATIONS.get(model_id)
    if locations and location and location not in locations:
        return f"Vertex AI의 {location} 리전에서 지원하지 않습니다. 지원 리전은 {', '.join(locations)}입니다."
    return None


def vertex_location(db) -> str | None:
    # No Vertex route is active for an unconfigured provider (e.g. fixture runs).
    config = db.scalar(select(ProviderSettingRecord.configuration).where(
        ProviderSettingRecord.provider == "google", ProviderSettingRecord.enabled.is_(True),
    ))
    return str(config.get("location") or "us-central1") if config is not None else None


def unavailable_reason(row: ModelCatalogRecord, location: str | None) -> str | None:
    if row.provider_key == "google":
        return vertex_unavailable_reason(row.exact_model_id, (row.properties or {}).get("vertex_location", location))
    return None


class ModelUnavailableError(ValueError):
    pass


def execution_model(db, alias: str, *, location: str | None = None) -> ModelCatalogRecord | None:
    """Distinguish a disabled catalog entry from an unregistered local executor."""
    row = db.get(ModelCatalogRecord, alias)
    if row is not None:
        if row.provider_key == "google" and location is None:
            location = vertex_location(db)
        reason = unavailable_reason(row, location)
        if reason or not row.enabled:
            raise ModelUnavailableError(f"{alias} · {reason or '비활성화된 모델입니다.'} 다른 모델을 선택하세요.")
    return row


def _insert(db, table):
    return (pg_insert if db.bind.dialect.name == "postgresql" else sqlite_insert)(table)


def ensure_model_catalog(db) -> None:
    """Atomic, insert-only, once per database; never overwrite operator changes."""
    seeds = {
        "initial-models.v1": None,
        "timed-narration.v1": {"elevenlabs.audio.narration"},
        "google-nano-banana.v1": {"google.image.nano-banana-3", "google.image.nano-banana-2.1"},
    }
    fixture = None
    for key, aliases in seeds.items():
        claim = _insert(db, ModelCatalogSeedRecord).values(key=key).on_conflict_do_nothing().returning(ModelCatalogSeedRecord.key)
        if db.execute(claim).scalar_one_or_none() is None:
            continue
        if fixture is None:
            fixture = json.loads((Path(__file__).parent / "fixtures" / "models.v1.json").read_text())
            if fixture["schema_version"] != "model.catalog.v1":
                raise ValueError("Unsupported model catalog fixture")
        for row in fixture["models"]:
            if aliases is None or row["logical_alias"] in aliases:
                db.execute(_insert(db, ModelCatalogRecord).values(**row).on_conflict_do_nothing())
    db.commit()


def catalog_rows(db, *, providers=(), enabled_only=False):
    query = select(ModelCatalogRecord).order_by(ModelCatalogRecord.sort_order, ModelCatalogRecord.logical_alias)
    if providers:
        query = query.where(ModelCatalogRecord.provider_key.in_(providers))
    if enabled_only:
        query = query.where(ModelCatalogRecord.enabled.is_(True))
    return list(db.scalars(query))


class DatabaseModelRegistry(Mapping[str, str]):
    """Read-only adapter for existing provider clients; no process-local cache."""
    def __init__(self, *providers: str):
        self.providers = providers

    def snapshot(self) -> dict[str, str]:
        with SessionLocal() as db:
            location = vertex_location(db)
            return {
                row.logical_alias: row.exact_model_id
                for row in catalog_rows(db, providers=self.providers, enabled_only=True)
                if not unavailable_reason(row, location)
            }

    def lookup(self, alias: str, *, location: str | None = None) -> ModelCatalogRecord:
        with SessionLocal() as db:
            row = execution_model(db, alias, location=location)
            if row is None or (self.providers and row.provider_key not in self.providers):
                raise KeyError(alias)
            return row

    def __getitem__(self, alias: str) -> str:
        try:
            return self.lookup(alias).exact_model_id
        except ModelUnavailableError as exc:
            raise KeyError(alias) from exc

    def __iter__(self) -> Iterator[str]:
        return iter(self.snapshot())

    def __len__(self) -> int:
        return len(self.snapshot())

    def items(self):
        return self.snapshot().items()


def model_properties(alias: str) -> dict:
    with SessionLocal() as db:
        row = db.get(ModelCatalogRecord, alias)
        return dict(row.properties) if row else {}


def model_pricing(provider: str, model: str) -> dict:
    with SessionLocal() as db:
        rows = db.scalars(select(ModelCatalogRecord).where(
            ModelCatalogRecord.provider_key == provider, ModelCatalogRecord.exact_model_id == model,
        ).order_by(ModelCatalogRecord.logical_alias))
        return next((dict(row.pricing) for row in rows if row.pricing), {})


def register_model(db, values: dict, *, source="manual") -> ModelCatalogRecord:
    alias, provider, modality = values["logical_alias"], values["provider_key"], values["modality"]
    family = "local" if provider in {"chatgpt", "claude"} else modality
    if not alias.startswith(f"{provider}.{family}."):
        raise ValueError("Alias must match the provider and capability family")
    if db.get(ModelCatalogRecord, alias):
        raise ValueError("Model alias already exists; register a new alias to change a model")
    candidate = openai_model_candidate(values["exact_model_id"]) if provider == "openai" else None
    properties = candidate["properties"] if candidate else {}
    order = (db.scalar(select(func.max(ModelCatalogRecord.sort_order))) or 0) + 1
    result = db.execute(_insert(db, ModelCatalogRecord).values(**values, source=source, properties=properties, sort_order=order)
                        .on_conflict_do_nothing().returning(ModelCatalogRecord.logical_alias)).scalar_one_or_none()
    if result is None:
        raise ValueError("Model alias already exists; register a new alias to change a model")
    row = db.get(ModelCatalogRecord, alias)
    return row


def openai_model_candidate(model_id: str) -> dict | None:
    """Only import families supported by our Responses/Images capabilities.

    /models does not advertise modalities; unknown and specialized families are
    left for manual registration, rather than guessing execution compatibility.
    """
    text_match = re.fullmatch(r"gpt-(\d+)(?:\.\d+)?(?:-(?:astra|sol|terra|luna|mini|nano|pro))?(?:-\d{4}-\d{2}-\d{2})?", model_id)
    if text_match and int(text_match[1]) >= 5:
        return {"logical_alias": f"openai.text.{model_id[4:]}", "exact_model_id": model_id,
                "provider_key": "openai", "modality": "text", "properties": {}}
    image_match = re.fullmatch(r"gpt-image-(\d+)(?:\.\d+)?(?:-(?:sunburst|flare))?(?:-\d{4}-\d{2}-\d{2})?", model_id)
    if image_match and int(image_match[1]) >= 2:
        return {"logical_alias": f"openai.image.{model_id[10:]}", "exact_model_id": model_id,
                "provider_key": "openai", "modality": "image", "properties": {"custom_image_size": True}}
    return None


def sync_openai_models(db, model_ids: list[str]) -> dict:
    added, skipped = [], []
    order = (db.scalar(select(func.max(ModelCatalogRecord.sort_order))) or 0) + 1
    for model_id in sorted(set(model_ids), reverse=True):
        candidate = openai_model_candidate(model_id)
        if candidate is None:
            skipped.append(model_id)
            continue
        # A refresh never remaps aliases, re-enables disabled models, changes
        # prices, or removes a model absent from a single account's response.
        result = db.execute(_insert(db, ModelCatalogRecord).values(
            **candidate, enabled=True, source="openai_sync", sort_order=order, pricing={},
        ).on_conflict_do_nothing().returning(ModelCatalogRecord.logical_alias)).scalar_one_or_none()
        if result:
            added.append(result)
            order += 1
    return {"added": added, "skipped": skipped, "discovered": len(set(model_ids))}
