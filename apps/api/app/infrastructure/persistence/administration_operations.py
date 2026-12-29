from __future__ import annotations

import os
import logging
from typing import Any, Callable

from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError

from ...contexts.administration.application import (
    FontRegistrationCommand,
    FontUpdateCommand,
    ProviderSettingsCommand,
    SkillRegistrationCommand,
)
from ...contexts.administration.domain import (
    AdministrationNotFoundError,
    AdministrationPayloadTooLargeError,
    AdministrationUnsupportedMediaError,
    AdministrationValidationError,
    AdministrationUnavailableError,
)
from ...database import (
    ArtifactRecord,
    CanvasRecord,
    CanvasRunRecord,
    ExperimentRunRecord,
    FontRecord,
    FormatRecord,
    ProviderSettingRecord,
    ReferenceRecord,
    RunRecord,
    SessionLocal,
    WorkflowDefinitionRecord,
)
from ...domain import NodeStatus
from ...font_registry import FONT_MAX_BYTES, inspect_font, list_fonts, register_font, update_font_profile, get_fonts_by_ids
from ...font_browsing import browse_fonts, font_facets, registered_catalog_variants
from ...font_languages import language_catalog
from ...google_fonts import download_google_font, search_google_fonts
from ...noonnu_fonts import download_noonnu_font, get_noonnu_font, search_noonnu_fonts
from ...project_skills import (
    SKILL_MAX_BYTES,
    activate_project_skill_version,
    list_project_skill_versions,
    list_project_skills,
    parse_project_skill_content,
    register_project_skill,
    set_project_skill_enabled,
)
from ...provider_settings import (
    PROVIDER_DEFINITIONS,
    ensure_provider_settings,
    get_provider_record,
    provider_auth_method_key,
    provider_is_configured,
    provider_settings_payload,
    update_provider_settings,
)

from ...service import audit
from ...storage import get_storage
from ...video_downloaders import configured_video_downloader_name


class SqlAlchemyAdministrationOperations:
    def __init__(self, session_factory: Callable[[], Session] = SessionLocal) -> None:
        self._session_factory = session_factory

    def list_fonts(self, include_retired: bool) -> list[dict[str, Any]]:
        return self._read_fonts(lambda db: list_fonts(db, include_retired=include_retired))

    def _read_fonts(self, operation):
        try:
            with self._session_factory() as db:
                return operation(db)
        except SQLAlchemyError as exc:
            logging.getLogger(__name__).exception("Font registry listing failed")
            detail = ("서버 저장 공간이 부족해 폰트 목록을 불러오지 못했습니다."
                      if getattr(getattr(exc, "orig", None), "sqlstate", None) == "53100"
                      else "폰트 목록을 불러오지 못했습니다. 잠시 후 새로고침해 주세요.")
            raise AdministrationUnavailableError(detail) from exc

    def browse_fonts(self, options: dict[str, Any]) -> dict[str, Any]:
        return self._read_fonts(lambda db: browse_fonts(db, **options))

    def font_facets(self, include_retired: bool) -> dict[str, Any]:
        return self._read_fonts(lambda db: font_facets(db, include_retired=include_retired))

    def selected_fonts(self, ids: list[str]) -> list[dict[str, Any]]:
        return self._read_fonts(lambda db: get_fonts_by_ids(db, ids))

    def font_languages(self) -> dict[str, Any]:
        return language_catalog()

    def search_google_fonts(self, query: str, korean_only: bool, offset: int, limit: int) -> dict[str, Any]:
        result = search_google_fonts(query, korean_only, offset, limit)
        installed = self._read_fonts(lambda db: registered_catalog_variants(db, "google", [item["family"] for item in result["items"]]))
        return {**result, "items": [{**item, "registered_variants": installed.get(item["family"], {})} for item in result["items"]]}

    def import_google_font(self, family: str, variant: str) -> dict[str, Any]:
        downloaded = download_google_font(family, variant)
        return self.register_font(FontRegistrationCommand(**downloaded, created_by="local-user"))

    def search_noonnu_fonts(self, query: str, page: int) -> dict[str, Any]:
        return search_noonnu_fonts(query, page)

    def get_noonnu_font(self, font_id: int) -> dict[str, Any]:
        detail = get_noonnu_font(font_id)
        installed = self._read_fonts(lambda db: registered_catalog_variants(db, "noonnu", [str(font_id)]))
        return {**detail, "registered_variants": installed.get(str(font_id), {})}

    def import_noonnu_font(self, font_id: int, variant: str) -> dict[str, Any]:
        return self.register_font(FontRegistrationCommand(**download_noonnu_font(font_id, variant), created_by="local-user"))

    def register_font(self, command: FontRegistrationCommand) -> dict[str, Any]:
        if not command.filename.lower().endswith((".ttf", ".otf")):
            raise AdministrationUnsupportedMediaError(
                "only individual TTF and OTF font faces can be registered"
            )
        if not command.content:
            raise AdministrationValidationError("font file is empty")
        if len(command.content) > FONT_MAX_BYTES:
            raise AdministrationPayloadTooLargeError("font file exceeds the 96 MB limit")
        with self._session_factory() as db:
            try:
                inspect_font(command.content)
                payload, created = register_font(
                    db,
                    content=command.content,
                    filename=command.filename,
                    content_type=command.content_type,
                    display_name=command.display_name,
                    license_name=command.license_name,
                    created_by=command.created_by,
                    source_metadata=command.source_metadata,
                )
            except ValueError as exc:
                raise AdministrationValidationError(str(exc)) from exc
            db.commit()
            return {**payload, "created": created}

    def update_font(self, command: FontUpdateCommand) -> dict[str, Any]:
        with self._session_factory() as db:
            font = db.get(FontRecord, command.font_id)
            if font is None:
                raise AdministrationNotFoundError("font is not registered")
            try:
                result = update_font_profile(db, font, **command.values)
            except ValueError as exc:
                raise AdministrationValidationError(str(exc)) from exc
            db.commit()
            return result

    def storage_operation(self, action: str, values: dict[str, Any]) -> dict[str, Any]:
        from ...storage_profiles import list_storage_profiles, save_storage_profile, check_storage_profile, activate_storage_profile, rotate_storage_credentials
        from ...storage_migration import migration_plan, migrate_batch
        from ...storage import StorageError
        operations = {"rotate": rotate_storage_credentials, "list": list_storage_profiles, "save": save_storage_profile, "test": check_storage_profile,
                      "activate": activate_storage_profile, "plan": migration_plan, "migrate": migrate_batch}
        try:
            return operations[action](**values)
        except (StorageError, ValueError) as exc:
            raise AdministrationValidationError(str(exc)) from exc

    def list_provider_settings(self) -> list[dict[str, Any]]:
        with self._session_factory() as db:
            return [provider_settings_payload(record) for record in ensure_provider_settings(db)]

    def update_provider_settings(self, command: ProviderSettingsCommand) -> dict[str, Any]:
        provider = command.provider.strip().lower()
        if provider not in PROVIDER_DEFINITIONS:
            raise AdministrationNotFoundError("provider not found")
        with self._session_factory() as db:
            record = get_provider_record(db, provider)
            if record is None:
                ensure_provider_settings(db)
                record = get_provider_record(db, provider)
            if record is None:
                raise AdministrationNotFoundError("provider not found")
            try:
                updated = update_provider_settings(
                    db,
                    record,
                    enabled=command.enabled,
                    auth_method=command.auth_method,
                    values=command.values,
                    clear_fields=command.clear_fields,
                )
            except ValueError as exc:
                raise AdministrationValidationError(str(exc)) from exc
            audit(
                db,
                "provider.settings.updated",
                updated.id,
                {
                    "provider": provider,
                    "enabled": updated.enabled,
                    "auth_method": command.auth_method,
                    "updated_fields": sorted(command.values),
                    "cleared_fields": sorted(command.clear_fields),
                },
            )
            db.commit()
            return provider_settings_payload(updated)

    @staticmethod
    def _usage(db: Session) -> dict[str, dict[str, Any]]:
        return {
            str(alias): {
                "usage_count": int(count),
                "recorded_cost_usd": float(cost or 0),
                "last_used_at": last_used_at,
            }
            for alias, count, cost, last_used_at in db.execute(
                select(
                    ExperimentRunRecord.model_alias,
                    func.count(),
                    func.coalesce(func.sum(ExperimentRunRecord.cost_usd), 0.0),
                    func.max(ExperimentRunRecord.created_at),
                ).group_by(ExperimentRunRecord.model_alias)
            ).all()
        }

    @staticmethod
    def _usage_for(usage: dict[str, dict[str, Any]], alias: str) -> dict[str, Any]:
        return usage.get(alias, {"usage_count": 0, "recorded_cost_usd": 0.0, "last_used_at": None})

    def list_models(self) -> list[dict[str, Any]]:
        from ...model_catalog import catalog_rows, unavailable_reason
        with self._session_factory() as db:
            usage = self._usage(db)
            settings = {key: get_provider_record(db, key) for key in PROVIDER_DEFINITIONS}
            rows = []
            for model in catalog_rows(db):
                key = model.provider_key
                setting = settings.get("openai" if key == "chatgpt" else key)
                auth = provider_auth_method_key(setting) if setting else None
                configured = bool(setting and provider_is_configured(setting))
                if key == "openai":
                    configured = configured and auth == "api_key"
                elif key == "chatgpt":
                    configured = configured and auth == "chatgpt_oauth"
                elif key == "claude":
                    configured = configured and auth == "setup_token"
                definition = PROVIDER_DEFINITIONS.get(key)
                label = {"google": "Google", "openai": "OpenAI", "chatgpt": "ChatGPT Subscription", "claude": "Claude Code", "fal": "fal.ai"}.get(key, definition.label if definition else key)
                region = "Local Codex CLI" if key == "chatgpt" else "Local Claude Code CLI" if key == "claude" else f"{label} API"
                configuration = f"{label} configured" if configured else f"{label} is not configured"
                if key == "google":
                    config = dict(setting.configuration or {}) if setting else {}
                    region = str(config.get("speech_location") or "us") if model.modality == "stt" else "global" if model.logical_alias in {"google.tts.latest", "google.video.omni.vertex"} else str(config.get("location") or "us-central1")
                    region = (model.properties or {}).get("vertex_location", region)
                    configuration = config.get("project_id") or "Google Service Account is not configured"
                    if model.logical_alias == "google.video.omni":
                        continue  # Existing compatibility alias, hidden from new selections.
                reason = unavailable_reason(model, region if setting and setting.enabled else None)
                enabled = model.enabled and not reason
                rows.append({
                    "logical_alias": model.logical_alias, "exact_model_id": model.exact_model_id,
                    "provider": label, "provider_key": key, "modality": model.modality,
                    "region": region, "configured": configured, "configuration": configuration,
                    "enabled": enabled, "source": model.source, "unavailable_reason": reason,
                    "status": "active" if enabled and configured else "disabled",
                    **self._usage_for(usage, model.logical_alias),
                })
            return rows

    def register_model(self, values: dict[str, Any]) -> dict[str, Any]:
        from ...model_catalog import register_model
        try:
            with self._session_factory() as db:
                record = register_model(db, values)
                audit(db, "model.registered", record.logical_alias, {"exact_model_id": record.exact_model_id})
                db.commit()
        except ValueError as exc:
            raise AdministrationValidationError(str(exc)) from exc
        return next(row for row in self.list_models() if row["logical_alias"] == values["logical_alias"])

    def set_model_enabled(self, alias: str, enabled: bool) -> dict[str, Any]:
        from ...database import ModelCatalogRecord
        from ...model_catalog import unavailable_reason, vertex_location
        with self._session_factory() as db:
            row = db.get(ModelCatalogRecord, alias)
            if row is None:
                raise AdministrationNotFoundError("Model alias was not found")
            if enabled and (reason := unavailable_reason(row, vertex_location(db))):
                raise AdministrationValidationError(reason)
            row.enabled = enabled
            audit(db, "model.enabled" if enabled else "model.disabled", alias, {})
            db.commit()
        return {"logical_alias": alias, "enabled": enabled}

    def sync_openai_models(self) -> dict[str, Any]:
        from openai import OpenAIError
        from ...model_catalog import sync_openai_models
        from ...providers_openai import get_openai_generation_services
        with self._session_factory() as db:
            setting = get_provider_record(db, "openai")
            if not setting or provider_auth_method_key(setting) != "api_key" or not provider_is_configured(setting):
                raise AdministrationValidationError("Configure an OpenAI API key before syncing models")
        try:
            client = get_openai_generation_services().client.with_options(timeout=30, max_retries=0)
            model_ids = [model.id for model in client.models.list()]
        except OpenAIError as exc:
            raise AdministrationUnavailableError("OpenAI model sync failed; check provider credentials and connection") from exc
        with self._session_factory() as db:
            result = sync_openai_models(db, model_ids)
            audit(db, "models.synced", "openai", result)
            db.commit()
        return result

    def list_skills(self, include_disabled: bool) -> list[dict[str, Any]]:
        with self._session_factory() as db:
            return [skill.public_payload() for skill in list_project_skills(db, include_disabled=include_disabled)]

    def register_skill(self, command: SkillRegistrationCommand) -> dict[str, Any]:
        if len(command.content) > SKILL_MAX_BYTES:
            raise AdministrationPayloadTooLargeError("Project Skill exceeds the 256 KB limit")
        try:
            text = command.content.decode("utf-8")
            parsed = parse_project_skill_content(text, expected_id=command.expected_id, source="upload")
        except (UnicodeDecodeError, ValueError) as exc:
            raise AdministrationValidationError(str(exc)) from exc
        with self._session_factory() as db:
            stored, created = register_project_skill(db, parsed, created_by=command.created_by)
            audit(db, "skill.version_registered", stored.version_id or stored.id, {
                "skill_id": stored.id,
                "version": stored.version,
                "version_number": stored.version_number,
                "filename": command.filename,
                "created": created,
            })
            db.commit()
            return {**stored.public_payload(), "created": created}

    def list_skill_versions(self, skill_id: str) -> list[dict[str, Any]]:
        with self._session_factory() as db:
            try:
                return [skill.public_payload() for skill in list_project_skill_versions(db, skill_id)]
            except ValueError as exc:
                self._raise_skill_error(exc)

    def activate_skill_version(self, skill_id: str, version_number: int) -> dict[str, Any]:
        with self._session_factory() as db:
            try:
                skill = activate_project_skill_version(db, skill_id, version_number)
            except ValueError as exc:
                self._raise_skill_error(exc)
            audit(db, "skill.version_activated", skill.version_id or skill.id, {"skill_id": skill.id, "version": skill.version, "version_number": skill.version_number})
            db.commit()
            return skill.public_payload()

    def set_skill_enabled(self, skill_id: str, enabled: bool) -> dict[str, Any]:
        with self._session_factory() as db:
            try:
                skill = set_project_skill_enabled(db, skill_id, enabled)
            except ValueError as exc:
                self._raise_skill_error(exc)
            audit(db, "skill.installation_updated", skill.definition_id or skill.id, {"skill_id": skill.id, "enabled": enabled})
            db.commit()
            return skill.public_payload()

    @staticmethod
    def _raise_skill_error(exc: ValueError) -> None:
        if "not registered" in str(exc):
            raise AdministrationNotFoundError(str(exc)) from exc
        raise AdministrationValidationError(str(exc)) from exc

    def health(self) -> dict[str, Any]:
        with self._session_factory() as db:
            settings = {row.provider: row for row in db.scalars(select(ProviderSettingRecord)).all()}
            return {
                "status": "ok",
                "service": "frameflow-api",
                "storage_provider": get_storage().settings.provider,
                "generation_provider_mode": os.getenv("GENERATION_PROVIDER_MODE", "live"),
                "reference_provider_mode": os.getenv("REFERENCE_PROVIDER_MODE", "live"),
                "video_downloader_provider": configured_video_downloader_name(),
                "scene_search_provider_mode": os.getenv("SCENE_SEARCH_PROVIDER_MODE", "live"),
                "reference_analysis_mode": os.getenv("REFERENCE_ANALYSIS_MODE", "live"),
                "reference_audio_separator": os.getenv("REFERENCE_AUDIO_SEPARATOR", "demucs"),
                "format_provider_mode": os.getenv("FORMAT_PROVIDER_MODE", "live"),
                **{f"{provider}_configured": bool(settings.get(provider) and provider_is_configured(settings[provider])) for provider in ("google", "openai", "xai", "claude", "tripo")},
                "execution_backend": os.getenv("EXECUTION_BACKEND", "local").lower(),
            }

    def workspace_summary(self) -> dict[str, Any]:
        with self._session_factory() as db:
            count = lambda record: int(db.scalar(select(func.count()).select_from(record)) or 0)
            regular_runs = count(RunRecord)
            canvas_runs = count(CanvasRunRecord)
            active_statuses = [NodeStatus.READY, NodeStatus.QUEUED, NodeStatus.CLAIMED, NodeStatus.SUBMITTED, NodeStatus.RUNNING, NodeStatus.WAITING_INPUT, NodeStatus.RETRY_WAIT]
            active_regular = int(db.scalar(select(func.count()).select_from(RunRecord).where(RunRecord.status.in_(active_statuses))) or 0)
            active_canvas = int(db.scalar(select(func.count()).select_from(CanvasRunRecord).where(CanvasRunRecord.status.in_(active_statuses))) or 0)
            artifact_counts = {str(kind): int(value) for kind, value in db.execute(select(ArtifactRecord.type, func.count()).group_by(ArtifactRecord.type)).all()}
            return {
                "service": "frameflow-api",
                "environment": os.getenv("APP_ENV", "development"),
                "storage_provider": get_storage().settings.provider,
                "execution_backend": os.getenv("EXECUTION_BACKEND", "local").lower(),
                "references": count(ReferenceRecord),
                "canvases": count(CanvasRecord),
                "workflows": count(WorkflowDefinitionRecord),
                "formats": count(FormatRecord),
                "runs": regular_runs + canvas_runs,
                "regular_runs": regular_runs,
                "canvas_runs": canvas_runs,
                "active_runs": active_regular + active_canvas,
                "experiments": count(ExperimentRunRecord),
                "recorded_cost_usd": float(db.scalar(select(func.coalesce(func.sum(ExperimentRunRecord.cost_usd), 0.0))) or 0),
                "images": artifact_counts.get("Image", 0),
                "characters": artifact_counts.get("Character", 0),
                "videos": artifact_counts.get("Video", 0) + artifact_counts.get("FinalVideo", 0),
                "audio": artifact_counts.get("Audio", 0),
                "artifacts": sum(artifact_counts.values()),
            }
