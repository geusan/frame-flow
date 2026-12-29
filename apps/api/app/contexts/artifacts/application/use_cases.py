from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Literal

from ....domain import ArtifactResponse
from ..domain import BinaryContent, StoredContent
from ..character_poses import SavePoseCommand
from ..library_models import CollectionCreate, LibraryBatch, LibraryQuery, StackCreate

if TYPE_CHECKING:
    from .ports import ArtifactOperations


@dataclass(frozen=True)
class TrainCharacterLoraCommand:
    character_id: str
    trigger_word: str
    steps: int
    learning_rate: float
    image_artifact_ids: list[str] | None = None


@dataclass(frozen=True)
class SceneSearchCommand:
    artifact_id: str
    values: dict[str, Any]


@dataclass(frozen=True)
class CaptureFrameCommand:
    artifact_id: str
    values: dict[str, Any]


@dataclass(frozen=True)
class ImportArtifactUrlCommand:
    url: str


@dataclass(frozen=True)
class UploadArtifactCommand:
    filename: str
    content_type: str
    content: bytes


@dataclass(frozen=True)
class SaveImageEditCommand:
    artifact_id: str
    filename: str
    content_type: str
    content: bytes
    document: dict[str, Any]


class ArtifactApplication:
    def __init__(self, operations: "ArtifactOperations") -> None:
        self._operations = operations

    def library_page(self, query: LibraryQuery) -> dict[str, Any]:
        return self._operations.library_page(query)

    def library_detail(self, artifact_id: str) -> dict[str, Any]:
        return self._operations.library_detail(artifact_id)

    def update_library(self, command: LibraryBatch) -> dict[str, Any]:
        return self._operations.update_library(command)

    def create_asset_stack(self, command: StackCreate) -> dict[str, Any]:
        return self._operations.create_asset_stack(command)

    def asset_collections(self) -> list[dict[str, Any]]:
        return self._operations.asset_collections()

    def create_asset_collection(self, command: CollectionCreate) -> dict[str, Any]:
        return self._operations.create_asset_collection(command)

    def delete_asset_collection(self, collection_id: str) -> None:
        return self._operations.delete_asset_collection(collection_id)

    def list_artifacts_page(self, types: str, limit: int, offset: int, q: str = "") -> dict[str, Any]:
        return self._operations.list_artifacts_page(types, limit, offset, q)

    def list_artifacts(self, types: str, limit: int, offset: int) -> list[dict[str, Any]]:
        return self._operations.list_artifacts(types, limit, offset)

    def list_characters(self) -> list[dict[str, Any]]:
        return self._operations.list_characters()

    def list_character_poses(self, character_id: str) -> list[dict[str, Any]]:
        return self._operations.list_character_poses(character_id)

    def save_character_pose(self, command: SavePoseCommand) -> dict[str, Any]:
        return self._operations.save_character_pose(command)

    def edit_character_library(self, character_id: str, changes: dict[str, Any]) -> dict[str, Any]:
        return self._operations.edit_character_library(character_id, changes)

    def start_character_lora(self, command: TrainCharacterLoraCommand) -> dict[str, Any]:
        return self._operations.start_character_lora(command)

    def get_character_lora(self, character_id: str) -> dict[str, Any]:
        return self._operations.get_character_lora(character_id)

    def get_artifact(self, artifact_id: str) -> ArtifactResponse:
        return self._operations.get_artifact(artifact_id)

    def create_audio_asset(self, artifact_id: str) -> dict[str, Any]:
        return self._operations.create_audio_asset(artifact_id)

    def get_lineage(
        self,
        artifact_id: str,
        direction: Literal["ancestors", "descendants", "both"],
        depth: int,
    ) -> dict[str, object]:
        return self._operations.get_lineage(artifact_id, direction, depth)

    def search_scenes(self, command: SceneSearchCommand) -> dict[str, object]:
        return self._operations.search_scenes(command)

    def capture_frame(self, command: CaptureFrameCommand) -> dict[str, Any]:
        return self._operations.capture_frame(command)

    def preview_frame(self, artifact_id: str, timestamp_ms: int) -> BinaryContent:
        return self._operations.preview_frame(artifact_id, timestamp_ms)

    def create_upload_target(self, filename: str, content_type: str) -> dict[str, Any]:
        return self._operations.create_upload_target(filename, content_type)

    def import_url(self, command: ImportArtifactUrlCommand) -> dict[str, Any]:
        return self._operations.import_url(command)

    def upload(self, command: UploadArtifactCommand) -> dict[str, Any]:
        return self._operations.upload(command)

    def save_image_edit(self, command: SaveImageEditCommand) -> dict[str, Any]:
        return self._operations.save_image_edit(command)

    def create_download_url(self, artifact_id: str) -> dict[str, Any]:
        return self._operations.create_download_url(artifact_id)

    def get_content(self, artifact_id: str, *, download: bool = False) -> StoredContent:
        return self._operations.get_content(artifact_id, download=download)
