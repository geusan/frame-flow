"""One chat turn is one persisted director job. Resolve user-selected links before planning."""

from collections.abc import Callable
from typing import Literal
from uuid import NAMESPACE_URL, uuid5

from pydantic import Field, HttpUrl, TypeAdapter, model_validator

from ..contexts.artifacts.application import (
    ArtifactApplication,
    ImportArtifactUrlCommand,
)
from ..contexts.references.application import (
    ImportReferenceCommand,
    InspectReferencesCommand,
    ReferenceApplication,
)
from ..domain import ReferenceImportRequest
from .story import DirectionError, Episode, Identifier, Order, Strict

_url = TypeAdapter(HttpUrl)


class Link(Strict):
    url: str = Field(max_length=2083)
    role: Literal["reference", "material"]

    @model_validator(mode="after")
    def validate_http(self):
        parsed = _url.validate_python(self.url)
        if parsed.username or parsed.password:
            raise ValueError("로그인 정보가 포함된 주소는 사용할 수 없습니다.")
        return self


class Chat(Order):
    project_id: Identifier | None = None
    model_alias: str | None = Field(
        default=None, max_length=128, pattern=r"^openai\.(text|chat)\.[a-zA-Z0-9_.-]+$"
    )
    text: str = Field(max_length=6000)
    links: list[Link] = Field(default_factory=list, max_length=10)
    materials: list[Identifier] = Field(default_factory=list, max_length=6)
    limit: int = Field(default=3, ge=1, le=5)

    @model_validator(mode="after")
    def validate_turn(self):
        if not self.text and not self.materials:
            raise ValueError("메시지를 입력하거나 영상을 첨부하세요.")
        if self.project_id is None and self.revision != 1:
            raise ValueError("새 프로젝트의 버전을 확인하세요.")
        if self.project_id and self.model_alias is not None:
            raise ValueError("기존 프로젝트 모델은 설정에서 변경하세요.")
        urls = {str(_url.validate_python(link.url)) for link in self.links}
        if len(urls) != len(self.links) or any(
            link.url not in self.text for link in self.links
        ):
            raise ValueError("메시지에 있는 서로 다른 링크를 사용하세요.")
        references = sum(link.role == "reference" for link in self.links)
        if references > 4 or len(self.materials) + len(self.links) - references > 6:
            raise ValueError("참고 영상은 4개, 제작 소재는 6개까지 보낼 수 있습니다.")
        return self

    def key(self):
        # A retry without a response must locate the original first turn.
        return (
            self.project_id
            or "project_"
            + uuid5(NAMESPACE_URL, "frameflow/chat/" + self.request_id).hex
        )

    def message(self):
        text = self.text
        for link in sorted(self.links, key=lambda item: -len(item.url)):
            text = text.replace(
                link.url, "[참고 영상]" if link.role == "reference" else "[제작 소재]"
            )
        return text


class Reply(Strict):
    title: str = Field(min_length=1, max_length=60)
    prompt: str = Field(min_length=1, max_length=6000)
    reply: str = Field(min_length=1, max_length=1800)


class ChatProduction(Reply):
    episodes: list[Episode] = Field(max_length=5)


def import_links(
    order: Chat,
    references: ReferenceApplication,
    artifacts: ArtifactApplication,
    report: Callable[[str], None],
):
    sources, refs = list(order.materials), []
    for index, link in enumerate(order.links, 1):
        report(f"영상 링크 가져오는 중 {index}/{len(order.links)}")
        url = str(_url.validate_python(link.url))
        try:
            if link.role == "reference":
                (item,) = references.inspect(InspectReferencesCommand(urls=[url]))
                key = item.duplicate_reference_id
                if not key:
                    payload = ReferenceImportRequest(metadata=item)
                    key = references.import_reference(
                        ImportReferenceCommand(payload.model_dump(mode="python"))
                    )["reference_id"]
                if key not in refs:
                    refs.append(key)
            else:
                asset = artifacts.import_url(ImportArtifactUrlCommand(url=url))
                if asset["type"] != "Video":
                    raise DirectionError("제작 소재로 동영상 링크를 사용해 주세요.")
                sources.append(asset["artifact_id"])
        except DirectionError:
            raise
        except Exception as exc:
            raise DirectionError(
                f"{index}번째 영상을 가져오지 못했어요. 주소와 공개 여부, 길이를 확인해 주세요."
            ) from exc
    return sources, refs


def conversation(jobs):
    """Small conversational window. The persistent format and active rules carry longer-term decisions."""
    turns = []
    for job in jobs:
        if job.state != "ready" or job.kind != "chat":
            continue
        turns.append(
            {
                "user": Chat.model_validate(job.order).message()[:1500],
                "assistant": job.summary[:1200],
            }
        )
        if len(turns) == 8:
            break
    return turns[::-1]
