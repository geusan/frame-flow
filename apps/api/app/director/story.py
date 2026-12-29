"""Editorial decisions are authoring data. Only validated values reach Workflow inputs."""

import itertools
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator


class Strict(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, allow_inf_nan=False, strict=True
    )


Identifier = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
Role = Literal["hook", "context", "escalation", "reveal", "key_line", "ending"]


class DirectionError(ValueError):
    pass


class Format(Strict):
    prompt: str = Field(min_length=1, max_length=6000)


class Look(Strict):
    zoom: float = Field(ge=1, le=4)
    focus_x: float = Field(ge=0, le=1)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    outline: int = Field(ge=0, le=16)
    font_size: int = Field(ge=28, le=110)
    center_y: int = Field(ge=120, le=1800)


class Scene(Strict):
    source: int = Field(ge=0)
    start_ms: int = Field(ge=0)
    end_ms: int = Field(ge=100)
    role: Role
    reason: str = Field(min_length=1, max_length=300)
    caption: str = Field(max_length=40, pattern=r"^[^\r\n\t]*$")
    look: Look
    rules: list[Identifier] = Field(max_length=8)

    @property
    def duration(self):
        return self.end_ms - self.start_ms

    @model_validator(mode="after")
    def interval(self):
        if self.duration < 100:
            raise ValueError("구간이 너무 짧습니다.")
        return self


class Episode(Strict):
    title: str = Field(min_length=1, max_length=100)
    angle: str = Field(min_length=1, max_length=400)
    scenes: list[Scene] = Field(min_length=1, max_length=11)

    @property
    def duration(self):
        return sum(scene.duration for scene in self.scenes)


class Slate(Strict):
    episodes: list[Episode] = Field(max_length=5)
    summary: str = Field(min_length=1, max_length=800)


class Lesson(Strict):
    rule: str = Field(min_length=1, max_length=500)
    condition: str = Field(min_length=1, max_length=300)
    role: Literal[
        "all", "hook", "context", "escalation", "reveal", "key_line", "ending"
    ]
    replaces: list[Identifier] = Field(max_length=8)


class Replanned(Lesson):
    episode: Episode
    summary: str = Field(min_length=1, max_length=800)


class Correction(Lesson):
    look: Look
    caption: str | None = Field(max_length=40, pattern=r"^[^\r\n\t]*$")


class ProjectSettings(Strict):
    name: str = Field(min_length=1, max_length=100)
    prompt: str = Field(
        max_length=6000,
        default="핵심 장면으로 호기심을 유발하고, 맥락을 보존하며 결말을 보여준다.",
    )
    model_alias: str = Field(
        default="openai.text.quality", pattern=r"^openai\.(text|chat)\.[a-zA-Z0-9_.-]+$"
    )


class EditSettings(ProjectSettings):
    revision: int = Field(ge=1)


class ChangeRule(Strict):
    revision: int = Field(ge=1)
    state: Literal["confirmed", "ignored", "candidate"]


class Order(Strict):
    request_id: Identifier
    revision: int = Field(ge=1)


class Learn(Order):
    references: list[Identifier] = Field(min_length=1, max_length=4)


class Produce(Order):
    materials: list[Identifier] = Field(min_length=1, max_length=6)
    limit: int = Field(ge=1, le=5, default=3)
    brief: str = Field(max_length=1500, default="")


class Feedback(Order):
    run_id: Identifier
    start_ms: int = Field(ge=0)
    end_ms: int = Field(gt=0)
    feedback: str = Field(min_length=1, max_length=1500)
    remember: bool = True


class Replan(Feedback):
    """Return to the original source pool to change selection and story order."""


class Revise(Feedback):
    reference: Identifier | None = None
    font_id: Identifier | None = None


def format_prompt(prompt, rules):
    sections = [prompt]
    for state, label in (
        ("confirmed", "확정한 연출"),
        ("candidate", "비슷한 상황에서만 검토할 경험"),
    ):
        lines = [
            f"- [{rule['id']}] {rule['role']} · {rule['condition']} → {rule['rule']}"
            for rule in rules
            if rule["state"] == state
        ]
        if lines:
            sections.append(label + "\n" + "\n".join(lines))
    return "\n\n".join(filter(None, sections))


def validate_slate(slate: Slate, durations, limit, rules):
    if len(slate.episodes) > limit:
        raise DirectionError("선택한 제작 편수를 초과했습니다.")
    seen = set()
    for episode in slate.episodes:
        if episode.duration > 180000:
            raise DirectionError("한 편의 길이가 180초를 초과했습니다.")
        signature = tuple((s.source, s.start_ms, s.end_ms) for s in episode.scenes)
        if signature in seen or len(set(signature)) != len(signature):
            raise DirectionError("같은 구간으로 중복 기획했습니다.")
        seen.add(signature)
        for scene in episode.scenes:
            if scene.source >= len(durations) or scene.end_ms > durations[scene.source]:
                raise DirectionError("기획에 원본 범위를 벗어난 구간이 있습니다.")
            allowed = {
                r["id"]
                for r in rules
                if r["role"] in ("all", scene.role) and r["state"] != "ignored"
            }
            if not set(scene.rules) <= allowed:
                raise DirectionError("현재 장면에 사용할 수 없는 제작 규칙입니다.")


def timeline(episode):
    offset = 0
    for scene in episode.scenes:
        yield offset, offset + scene.duration, scene
        offset += scene.duration


def changed_settings(episode, order, correction):
    baseline = next(
        scene.look for a, b, scene in timeline(episode) if a <= order.start_ms < b
    )
    return {
        key: value
        for key, value in correction.look.model_dump().items()
        if getattr(baseline, key) != value
    }


def revise(episode: Episode, fonts, order: Revise, correction: Correction):
    """Split only affected intervals. Preserve source time, audio, and unrelated editorial choices."""
    if not 0 <= order.start_ms < order.end_ms <= episode.duration:
        raise DirectionError("수정 구간이 완성 영상의 범위를 벗어납니다.")
    scenes, result_fonts = [], []
    changes = changed_settings(episode, order, correction)
    for i, (a, b, scene) in enumerate(timeline(episode)):
        boundaries = sorted(
            {a, b, *[x for x in (order.start_ms, order.end_ms) if a < x < b]}
        )
        for start, end in itertools.pairwise(boundaries):
            if end - start < 100:
                raise DirectionError(
                    "장면 경계에서 0.1초 이내입니다. 구간을 장면 경계에 맞춰 주세요."
                )
            data = scene.model_dump()
            font = fonts[i]
            data.update(
                start_ms=scene.start_ms + start - a, end_ms=scene.start_ms + end - a
            )
            if start >= order.start_ms and end <= order.end_ms:
                data["look"].update(changes)
                data["rules"] = [
                    key for key in data["rules"] if key not in correction.replaces
                ]
                if correction.caption is not None:
                    data["caption"] = correction.caption
                font = order.font_id or font
            scenes.append(Scene.model_validate(data))
            result_fonts.append(font)
    if len(scenes) > 11:
        raise DirectionError("수정 후 11개 장면을 초과합니다. 장면 전체를 선택하세요.")
    return Episode(
        title=episode.title, angle=episode.angle, scenes=scenes
    ), result_fonts
