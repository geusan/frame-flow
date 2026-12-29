"""Immutable pose files and a character-scoped manifest in the active artifact store."""
from __future__ import annotations

import hashlib
import json
from datetime import timezone
from typing import Callable

from sqlalchemy import select

from ...contexts.artifacts.character_poses import POSE_SCHEMA, SavePoseCommand
from ...contexts.artifacts.domain import ArtifactNotFoundError, ArtifactServiceUnavailableError
from ...database import ArtifactRecord
from ...service import audit, create_artifact
from ...storage import StorageError, artifact_content_url

FILES = {
    "glb": ("Model3D", "model/gltf-binary"),
    "png": ("Image", "image/png"),
    "blend": ("BlendFile", "application/x-blender"),
}


def _poses(character_id: str):
    return select(ArtifactRecord).where(
        ArtifactRecord.type == "MetadataJSON", ArtifactRecord.schema_id == POSE_SCHEMA,
        ArtifactRecord.metadata_json["character_id"].as_string() == character_id,
    ).order_by(ArtifactRecord.created_at.desc())


def _public(row):
    meta = row.metadata_json
    created = row.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    return {
        "id": row.id, "created_at": created, "character_id": meta["character_id"],
        "document": meta["document"], "provider": meta["storage"]["provider"],
        "files": {key: {"artifact_id": value, "url": artifact_content_url(value)}
                  for key, value in meta["files"].items()},
    }


def _character(db, character_id, *, lock=False):
    query = select(ArtifactRecord.id).where(ArtifactRecord.type == "Character", ArtifactRecord.id == character_id)
    if db.scalar(query.with_for_update() if lock else query) is None:
        raise ArtifactNotFoundError("캐릭터를 찾을 수 없습니다.")


def list_poses(session_factory, character_id: str):
    with session_factory() as db:
        _character(db, character_id)
        return [_public(row) for row in db.scalars(_poses(character_id))]


def save_pose(session_factory, command: SavePoseCommand, build_blend: Callable[[bytes, int, int], bytes]):
    doc = command.document()
    character_id = command.character_id
    digest = hashlib.sha256(json.dumps(doc, sort_keys=True, ensure_ascii=False, allow_nan=False).encode())
    digest.update(command.glb)
    fingerprint = digest.hexdigest()
    previous = _poses(character_id).where(ArtifactRecord.metadata_json["fingerprint"].as_string() == fingerprint)
    # Reuse the original preview across browsers even if WebGL rasterization differs.
    with session_factory() as db:
        _character(db, character_id)
        saved = db.scalar(previous)
        if saved:
            return _public(saved)

    blend = build_blend(command.glb, doc["width"], doc["height"])
    if not blend.startswith((b"BLENDER", b"\x28\xb5\x2f\xfd", b"\x1f\x8b")):
        raise ArtifactServiceUnavailableError("Blender 파일을 만들지 못했습니다.")
    contents = {"glb": command.glb, "png": command.png, "blend": blend}
    common = {"source": "character_pose", "character_id": character_id, "immutable": True}
    try:
        with session_factory() as db:
            # Serialize concurrent saves for this character, never mutate a previous pose.
            _character(db, character_id, lock=True)
            saved = db.scalar(previous)
            if saved:
                return _public(saved)
            files = {}
            for ext, (kind, mime) in FILES.items():
                filename = f"pose-{fingerprint[:12]}.{ext}"
                parent = files.get("glb", character_id)
                row = create_artifact(
                    db, kind, schema_id=f"character.pose.{ext}.v1",
                    input_artifact_ids=[parent], input_artifact_roles={parent: "model" if files else "character"},
                    content=contents[ext], content_type=mime, filename=filename,
                    metadata={**common, "filename": filename, "pose_name": doc["name"]},
                )
                files[ext] = row.id
            manifest = {"schema_version": POSE_SCHEMA, "character_id": character_id, "document": doc, "files": files}
            filename = f"pose-{fingerprint[:12]}.json"
            row = create_artifact(
                db, "MetadataJSON", schema_id=POSE_SCHEMA, filename=filename,
                input_artifact_ids=[character_id, *files.values()],
                input_artifact_roles={character_id: "character", **{v: k for k, v in files.items()}},
                content=json.dumps(manifest, ensure_ascii=False, allow_nan=False).encode(), content_type="application/json",
                metadata={**common, **manifest, "filename": filename, "fingerprint": fingerprint},
            )
            db.flush()
            audit(db, "character.pose_saved", row.id, {"character_id": character_id, "files": files})
            result = _public(row)
            db.commit()
            return result
    except StorageError as exc:
        raise ArtifactServiceUnavailableError("포즈 파일을 저장할 수 없습니다. 저장소 연결을 확인하세요.") from exc
