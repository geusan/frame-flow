from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass(frozen=True)
class ProviderSubmission:
    provider_request_id: str
    provider_operation_id: str | None
    request_hash: str


class GenerationProvider(Protocol):
    logical_model: str

    def submit(self, payload: dict[str, Any], idempotency_key: str) -> ProviderSubmission: ...
    def cancel(self, operation_id: str) -> None: ...


# Compatibility mappings are live DB views, not startup snapshots.
from .model_catalog import DatabaseModelRegistry, model_properties

MODEL_REGISTRY = DatabaseModelRegistry("google")
OPENAI_MODEL_REGISTRY = DatabaseModelRegistry("openai")
LOCAL_SUBSCRIPTION_MODEL_REGISTRY = DatabaseModelRegistry("chatgpt", "claude")
XAI_MODEL_REGISTRY = DatabaseModelRegistry("xai")
FAL_MODEL_REGISTRY = DatabaseModelRegistry("fal")
TRIPO_MODEL_REGISTRY = DatabaseModelRegistry("tripo")
ELEVENLABS_MODEL_REGISTRY = DatabaseModelRegistry("elevenlabs")
MINIMAX_MODEL_REGISTRY = DatabaseModelRegistry("minimax")
ALL_MODEL_REGISTRY = DatabaseModelRegistry()


def model_id_for_alias(logical_alias: str, *, gemini_api: bool = False) -> str | None:
    model = ALL_MODEL_REGISTRY.get(logical_alias)
    if model and gemini_api:
        return model_properties(logical_alias).get("gemini_api_model_id", model)
    return model
