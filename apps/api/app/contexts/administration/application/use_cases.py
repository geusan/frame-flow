from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .ports import AdministrationOperations


@dataclass(frozen=True)
class FontRegistrationCommand:
    filename: str
    content_type: str
    content: bytes
    display_name: str | None
    license_name: str
    created_by: str
    source_metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class FontUpdateCommand:
    font_id: str
    values: dict[str, Any]


@dataclass(frozen=True)
class ProviderSettingsCommand:
    provider: str
    enabled: bool
    auth_method: str | None
    values: dict[str, str] = field(default_factory=dict)
    clear_fields: list[str] = field(default_factory=list)


@dataclass(frozen=True)
class SkillRegistrationCommand:
    filename: str
    content: bytes
    created_by: str
    expected_id: str | None = None


class AdministrationApplication:
    def __init__(self, operations: "AdministrationOperations") -> None:
        self._operations = operations

    def list_fonts(self, include_retired: bool = False) -> list[dict[str, Any]]:
        return self._operations.list_fonts(include_retired)

    def browse_fonts(self, options: dict[str, Any]) -> dict[str, Any]:
        return self._operations.browse_fonts(options)

    def font_facets(self, include_retired: bool = False) -> dict[str, Any]:
        return self._operations.font_facets(include_retired)

    def selected_fonts(self, ids: list[str]) -> list[dict[str, Any]]:
        return self._operations.selected_fonts(ids)

    def font_languages(self) -> dict[str, Any]:
        return self._operations.font_languages()

    def search_google_fonts(self, query: str, korean_only: bool, offset: int, limit: int) -> dict[str, Any]:
        return self._operations.search_google_fonts(query, korean_only, offset, limit)

    def import_google_font(self, family: str, variant: str) -> dict[str, Any]:
        return self._operations.import_google_font(family, variant)

    def search_noonnu_fonts(self, query: str, page: int) -> dict[str, Any]:
        return self._operations.search_noonnu_fonts(query, page)

    def get_noonnu_font(self, font_id: int) -> dict[str, Any]:
        return self._operations.get_noonnu_font(font_id)

    def import_noonnu_font(self, font_id: int, variant: str) -> dict[str, Any]:
        return self._operations.import_noonnu_font(font_id, variant)

    def register_font(self, command: FontRegistrationCommand) -> dict[str, Any]:
        return self._operations.register_font(command)

    def update_font(self, command: FontUpdateCommand) -> dict[str, Any]:
        return self._operations.update_font(command)

    def list_provider_settings(self) -> list[dict[str, Any]]:
        return self._operations.list_provider_settings()

    def update_provider_settings(self, command: ProviderSettingsCommand) -> dict[str, Any]:
        return self._operations.update_provider_settings(command)

    def list_models(self) -> list[dict[str, Any]]:
        return self._operations.list_models()

    def register_model(self, values: dict[str, Any]) -> dict[str, Any]:
        return self._operations.register_model(values)

    def set_model_enabled(self, alias: str, enabled: bool) -> dict[str, Any]:
        return self._operations.set_model_enabled(alias, enabled)

    def sync_openai_models(self) -> dict[str, Any]:
        return self._operations.sync_openai_models()

    def list_skills(self, include_disabled: bool = False) -> list[dict[str, Any]]:
        return self._operations.list_skills(include_disabled)

    def register_skill(self, command: SkillRegistrationCommand) -> dict[str, Any]:
        return self._operations.register_skill(command)

    def list_skill_versions(self, skill_id: str) -> list[dict[str, Any]]:
        return self._operations.list_skill_versions(skill_id)

    def activate_skill_version(self, skill_id: str, version_number: int) -> dict[str, Any]:
        return self._operations.activate_skill_version(skill_id, version_number)

    def set_skill_enabled(self, skill_id: str, enabled: bool) -> dict[str, Any]:
        return self._operations.set_skill_enabled(skill_id, enabled)

    def health(self) -> dict[str, Any]:
        return self._operations.health()

    def workspace_summary(self) -> dict[str, Any]:
        return self._operations.workspace_summary()

    def storage_operation(self, action: str, values: dict[str, Any]) -> dict[str, Any]:
        return self._operations.storage_operation(action, values)
