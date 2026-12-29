import json
import struct
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app.database import ArtifactEdgeRecord, ArtifactRecord, SessionLocal
from app.infrastructure.persistence import artifact_operations
from app.service import create_artifact

SETTINGS = {
    "name": "셀카", "aspect": "4:5", "preset": "셀카", "scene": "셀카 장면",
    "projection": "perspective", "framing": [0, 1.6, .5, 0, 1.4, .1, 1],
}
DIMENSIONS = dict(height_cm=163, chest_cm=87, waist_cm=67, shoulder_cm=36.5, hip_cm=92, underbust_cm=72)


def model(**kwargs):
    document = {
        "asset": {"version": "2.0"}, "cameras": [{"type": "perspective"}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "buffers": [{"byteLength": 36}], "nodes": [
            {"mesh": 0, "extras": {"schema": "mannequin.v1", "dimensions": DIMENSIONS, "pose": {"torso": {"turn": 5}}}},
            {"camera": 0},
        ], **kwargs,
    }
    raw = json.dumps(document).encode()
    raw += b" " * (-len(raw) % 4)
    return struct.pack("<4sIIII", b"glTF", 2, len(raw) + 20, len(raw), 0x4E4F534A) + raw


def character():
    with SessionLocal() as db:
        row = create_artifact(db, "Character", metadata={"name": "테스트"})
        db.commit()
        return f"/characters/{row.id}/poses"


def save(client, url, *, png=None, glb=None, **values):
    from io import BytesIO
    from PIL import Image
    out = BytesIO()
    Image.new("RGB", (40, 50)).save(out, "PNG")
    return client.post(url, data={"settings": json.dumps({**SETTINGS, **values})}, files={
        "png": ("pose.png", png or out.getvalue(), "image/png"),
        "glb": ("pose.glb", glb or model(), "model/gltf-binary"),
    })


def test_store_reopen_and_reuse_pose_files(client, monkeypatch):
    calls = []

    def build(data, width, height):
        calls.append((data, width, height))
        return b"BLENDER-v403test"

    monkeypatch.setattr(artifact_operations, "get_blender_execution_provider", lambda: SimpleNamespace(save_pose=build))
    first, second = character(), character()
    response = save(client, first)
    assert response.status_code == 201, response.text
    stored = response.json()
    assert stored["document"]["dimensions"] == DIMENSIONS
    assert stored["document"]["pose"] == {"torso": {"turn": 5}}
    assert stored["document"]["framing"] == SETTINGS["framing"]
    assert client.get(first).json() == [stored]
    assert client.get(second).json() == []
    assert save(client, first).json() == stored
    assert calls == [(model(), 40, 50)]
    files = stored["files"]
    assert set(files) == {"png", "glb", "blend"}
    for key, expected in (("glb", model()), ("blend", b"BLENDER-v403test"), ("png", b"\x89PNG")):
        download = client.get(f"/artifacts/{files[key]['artifact_id']}/content?download=true")
        assert download.content.startswith(expected)
        assert "attachment" in download.headers["content-disposition"]
        assert download.headers["content-disposition"].endswith("." + key)
    manifest = client.get(f"/artifacts/{stored['id']}/content").json()
    assert manifest["files"] == {k: f["artifact_id"] for k, f in files.items()}
    with SessionLocal() as db:
        assert set(db.scalars(select(ArtifactEdgeRecord.role).where(
            ArtifactEdgeRecord.child_artifact_id == stored["id"]))) == {"character", "glb", "png", "blend"}
    assert save(client, first, name="두 번째", scene="다른 장면").json()["id"] != stored["id"]
    assert client.get(first).json()[1] == stored


@pytest.mark.parametrize("payload", [
    {"name": " "}, {"glb": b"bad"}, {"png": b"bad"}, {"aspect": "9:16"}, {"framing": [0] * 7},
    {"glb": model(buffers=[{"uri": "external.bin"}])}, {"glb": model(images=[{"uri": "external.png"}])},
    {"glb": model(nodes=[])}, {"glb": model(cameras=[{"type": "orthographic"}])},
])
def test_invalid_poses_never_call_blender(client, monkeypatch, payload):
    monkeypatch.setattr(artifact_operations, "get_blender_execution_provider", lambda: pytest.fail("invalid pose"))
    url = character()
    assert save(client, url, **payload).status_code == 422
    assert client.get(url).json() == []


def test_pose_save_failure_never_publishes_incomplete_files(client, monkeypatch):
    def fail(*args):
        raise RuntimeError("worker unavailable")
    monkeypatch.setattr(artifact_operations, "get_blender_execution_provider", lambda: SimpleNamespace(save_pose=fail))
    url = character()
    assert save(client, "/characters/missing/poses").status_code == 404
    assert save(client, url).status_code == 503
    assert client.get(url).json() == []
