"""Editable authoring snapshots. Only their PNG belongs in an image workflow."""
from __future__ import annotations

from dataclasses import dataclass
from math import dist
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from ...character_motion.validation import parse_glb, inspect_image
from .domain import ArtifactPayloadTooLargeError, ArtifactValidationError

MAX_POSE_BYTES = 12 * 1024 * 1024
POSE_SCHEMA = "character.pose.v1"


class PoseSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)

    name: str = Field(min_length=1, max_length=80)
    scene: str = Field(default="", max_length=1500)
    preset: str = Field(default="", max_length=40)
    aspect: str = Field(pattern=r"^[1-9]\d?:[1-9]\d?$")
    projection: Literal["perspective", "orthographic"]
    framing: list[float] = Field(min_length=7, max_length=8)

    @model_validator(mode="after")
    def validate_frame(self):
        a, b = map(int, self.aspect.split(":"))
        frame = self.framing
        ortho = self.projection == "orthographic"
        if not self.name.strip() or not .25 <= a / b <= 4:
            raise ValueError("invalid pose name or aspect")
        if (len(frame) != (8 if ortho else 7) or max(map(abs, frame)) >= 30
                or dist(frame[:3], frame[3:6]) < .001 or not .65 <= frame[6] <= 5
                or (ortho and frame[7] <= 0)):
            raise ValueError("invalid pose camera")
        return self


class MannequinState(BaseModel):
    model_config = ConfigDict(strict=True, allow_inf_nan=False)

    pose: dict[Literal["torso", "leftArm", "rightArm", "leftLeg", "rightLeg"], dict[str, float]]
    dimensions: dict[str, float]

    @model_validator(mode="after")
    def validate_pose(self):
        required = {"height_cm", "shoulder_cm", "chest_cm", "underbust_cm", "waist_cm", "hip_cm"}
        if (not required <= self.dimensions.keys() <= required | {"weight_kg"}
                or not all(0 < n <= 9999 for n in self.dimensions.values())):
            raise ValueError("invalid mannequin dimensions")
        for part, angles in self.pose.items():
            keys = ({"lean", "turn", "tilt", "nod", "look", "roll"} if part == "torso" else
                    {"lift", "spread", "twist", "elbow", "wrist", "hand"} if part.endswith("Arm") else
                    {"thigh", "apart", "knee", "ankle"})
            if not angles.keys() <= keys or any(abs(n) > 180 for n in angles.values()):
                raise ValueError("invalid joint angles")
        return self


@dataclass(frozen=True)
class SavePoseCommand:
    character_id: str
    settings: PoseSettings
    png: bytes
    glb: bytes

    def document(self) -> dict:
        if max(len(self.png), len(self.glb)) > MAX_POSE_BYTES:
            raise ArtifactPayloadTooLargeError("포즈 파일은 각각 12MB까지 저장할 수 있습니다.")
        try:
            image = inspect_image(self.png, "image/png")
            a, b = map(int, self.settings.aspect.split(":"))
            if (image.format != "png" or not self.png.endswith(b"IEND\xaeB\x60\x82")
                    or not 0 < min(image.width, image.height) <= max(image.width, image.height) <= 4096
                    or abs(image.width * b - image.height * a) > max(a, b)):
                raise ValueError("invalid pose PNG")
            model = parse_glb(self.glb)
            # Never let the Blender importer resolve linked files or textures.
            buffers = model["buffers"]
            if (len(buffers) != 1 or "uri" in buffers[0] or model.get("images")
                    or model.get("extensionsUsed") or not model["meshes"]
                    or len(model["cameras"]) != 1 or model["cameras"][0]["type"] != self.settings.projection):
                raise ValueError("invalid pose GLB")
            nodes = model["nodes"]
            if not any(n.get("camera") == 0 for n in nodes):
                raise ValueError("missing camera")
            body, = [n["extras"] for n in nodes if n.get("extras", {}).get("schema") == "mannequin.v1"]
            state = MannequinState.model_validate(body)
            return {**self.settings.model_dump(), **state.model_dump(), "width": image.width, "height": image.height}
        except (ValueError, TypeError, KeyError, AttributeError, IndexError, RecursionError) as exc:
            raise ArtifactValidationError("마네킹 포즈 GLB와 같은 구도의 PNG를 확인하세요.") from exc
