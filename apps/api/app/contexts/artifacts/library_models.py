"""Validated library commands. Organization does not change media contracts."""
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

AssetRole = Literal["source", "intermediate", "result", "unknown"]
AssetExtent = Literal["full", "segment", "frame", "unknown"]
LibraryView = Literal["results", "all", "inbox", "archived"]


class LibraryFilters(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    q: str = Field(default="", max_length=240)
    view: LibraryView = "all"
    role: AssetRole | None = None
    extent: AssetExtent | None = None
    tag: str = Field(default="", max_length=64)
    grouped: bool = True
    sort: Literal["newest", "oldest", "name"] = "newest"


class LibraryQuery(LibraryFilters):
    types: str = "Image,Video,FinalVideo,Audio"
    collection_id: str = ""
    stack_id: str = ""
    limit: int = Field(default=24, ge=1, le=100)
    offset: int = Field(default=0, ge=0)

    @field_validator("types")
    @classmethod
    def media_types(cls, value: str) -> str:
        values = list(dict.fromkeys(part.strip() for part in value.split(",")))
        if not values or not set(values) <= {"Image", "Video", "FinalVideo", "Audio"}:
            raise ValueError("지원하지 않는 자산 유형입니다.")
        return ",".join(values)


class LibraryChanges(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str | None = Field(default=None, max_length=240)
    role: AssetRole | None = None
    extent: AssetExtent | None = None
    preferred: bool | None = None
    archived: bool | None = None
    reviewed: bool | None = None
    tags: list[str] | None = Field(default=None, max_length=30)
    add_tags: list[str] = Field(default_factory=list, max_length=30)
    add_collection_id: str | None = None
    remove_collection_id: str | None = None
    unstack: bool = False

    @field_validator("tags", "add_tags")
    @classmethod
    def normalized_tags(cls, values: list[str] | None) -> list[str] | None:
        if values is None:
            return None
        tags = list(dict.fromkeys(tag.strip() for tag in values if tag.strip()))
        if any(len(tag) > 64 for tag in tags):
            raise ValueError("태그는 64자 이내로 입력해 주세요.")
        return tags

    @model_validator(mode="after")
    def non_null_flags(self):
        for key in ("preferred", "archived", "reviewed", "tags"):
            if key in self.model_fields_set and getattr(self, key) is None:
                raise ValueError(f"{key}에는 null을 사용할 수 없습니다.")
        return self


class LibraryBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    artifact_ids: list[str] = Field(min_length=1, max_length=100)
    changes: LibraryChanges


class StackCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    artifact_ids: list[str] = Field(min_length=2, max_length=100)
    name: str = Field(min_length=1, max_length=160)
    kind: Literal["versions", "variants"] = "variants"


class CollectionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=120)
    filters: LibraryFilters | None = None
