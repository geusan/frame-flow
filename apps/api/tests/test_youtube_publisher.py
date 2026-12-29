"""Exercise the bundled publishing helper against the isolated Frameflow API."""
import sys
from argparse import Namespace
from pathlib import Path

import pytest

from app.database import ArtifactRecord, SessionLocal


@pytest.fixture()
def publisher(monkeypatch):
    root = Path(__file__).resolve().parents[3]
    monkeypatch.syspath_prepend(str(root / ".codex/skills/youtube-publisher/scripts"))
    import publisher

    return publisher


@pytest.fixture()
def invoke(client, monkeypatch, publisher):
    def local_api(path, method="GET", body=None):
        assert path.startswith(("asset-library/", "artifacts/"))
        response = client.request(method, "/" + path, json=body)
        assert response.is_success, response.text
        return response.json()

    monkeypatch.setattr(publisher, "api", local_api)
    with SessionLocal() as db:
        for key, digest in [("final", "a"), ("copy", "a"), ("other", "b"), ("reference", "c")]:
            metadata = {"storage": {"content_type": "video/mp4", "size_bytes": 4500}}
            if key == "reference":
                metadata["source_url"] = "https://example.org/input"
            db.add(ArtifactRecord(id=key, type="Video", uri=f"memory://test/{key}",
                                  sha256=digest * 64, metadata_json=metadata))
        db.commit()

    def run(*args, channel="호국소녀"):
        monkeypatch.setattr(sys, "argv", ["publisher.py", "--channel", channel, *args])
        return publisher.main()

    return run


def test_queue_and_confirmed_receipt_are_idempotent_and_channel_scoped(invoke, client):
    extra = client.post("/asset-library/collections", json={"name": "보존"}).json()
    client.patch("/asset-library/items", json={
        "artifact_ids": ["final"], "changes": {"add_collection_id": extra["id"], "add_tags": ["검토"]},
    }).raise_for_status()
    stage = ["stage", "--asset", "final"]
    apply = ["--expect", "final", "--apply"]
    done = ["complete", "--asset", "final", "--video-id", "TestID_1234", *apply]
    assert invoke(*stage)["folders"] == []
    with pytest.raises(ValueError):
        invoke(*stage, "--expect", "other", "--apply")
    with pytest.raises(ValueError):
        invoke(*done)
    assert not invoke("queue")["exists"]
    for _ in range(2):
        assert invoke(*stage, *apply)["folders"] == ["업로드 대기"]
    assert [row["id"] for row in invoke("queue")["items"]] == ["final"]
    with pytest.raises(ValueError):
        invoke("stage", "--asset", "copy", "--expect", "copy", "--apply")
    for _ in range(2):
        receipt = invoke(*done)
        assert receipt["folders"] == ["업로드 완료"]
        assert receipt["recorded_video_ids"] == ["TestID_1234"]
    assert not invoke("queue")["items"]
    asset = client.get("/asset-library/items/final").json()["asset"]
    assert "검토" in asset["tags"]
    assert {c["name"] for c in asset["collections"]} == {"보존", "호국소녀 · 업로드 완료"}
    with pytest.raises(ValueError):
        invoke(*stage, *apply)
    client.patch("/asset-library/items", json={
        "artifact_ids": ["final"], "changes": {"archived": True},
    }).raise_for_status()
    check = invoke("check", "--asset", "copy")
    assert check["local_block"] and check["same_files"][0]["archived"]
    assert not invoke("check", "--asset", "copy", channel="다른 채널")["local_block"]
    assert not invoke("check", "--asset", "other")["local_block"]


def test_reject_reference_and_ambiguous_folder(invoke, client):
    with pytest.raises(ValueError):
        invoke("check", "--asset", "reference")
    for _ in range(2):
        client.post("/asset-library/collections", json={"name": "호국소녀 · 업로드 대기"}).raise_for_status()
    with pytest.raises(ValueError):
        invoke("stage", "--asset", "final", "--expect", "final", "--apply")


def test_pinned_primary_output_only(publisher, monkeypatch):
    output = {"node_id": "short", "port_key": "video", "port_type": "media.video.v1", "primary": True}
    result = {"canvas_node_id": "short", "status": "SUCCEEDED", "output_artifact_ids": ["final"]}
    run = {"id": "run", "source_type": "WORKFLOW_VERSION", "graph": {}, "status": "SUCCEEDED",
           "workflow_definition_id": "wf", "workflow_version_id": "pinned",
           "node_runs": [result, {**result, "canvas_node_id": "master", "output_artifact_ids": ["review"]}]}
    data = {"canvas-runs/run": run, "workflows/wf/versions": [
        {"id": "newer", "output_schema": {"outputs": [{**output, "node_id": "master"}]}},
        {"id": "pinned", "output_schema": {"outputs": [output, {**output, "node_id": "master", "primary": False}]}},
    ]}
    monkeypatch.setattr(publisher, "api", data.__getitem__)
    args = Namespace(canvas=None, asset=None, run="run")
    assert publisher.select(args)[0] == "final"
    run["graph"]["target_node_id"] = "short"
    with pytest.raises(ValueError):
        publisher.select(args)
    run["graph"].clear()
    result["output_artifact_ids"].append("second")
    with pytest.raises(ValueError):
        publisher.select(args)


def test_saved_draft_must_still_match_run_despite_annotation_and_revision_change(publisher):
    node = {"id": "short", "type_key": "video.retime", "contract_version": 1,
            "definition_digest": "v1", "config": {"speed_multiplier": 1.4}}
    snapshot = {"id": "short", "data": {
        "key": "video.retime", "contractVersion": 1, "definitionDigest": "v1",
        "config": {"speed_multiplier": 1.4},
    }}
    runtime = {"status": "SUCCEEDED", "outputArtifactIds": ["final"]}
    canvas = {"revision": 2, "last_run": {"id": "run"}, "document": {
        "graph": {"nodes": [node], "elements": [{"id": "note"}], "edges": []},
        "runtime": {"nodes": {"short": runtime}},
    }}
    note = {"id": "note", "data": {"key": "utility.sticky", "executable": False}}
    run = {"id": "run", "graph": {"canvas_revision": 1, "nodes": [snapshot, note], "edges": []}}
    publisher.verify_draft(canvas, run, "short", "final")
    with pytest.raises(ValueError):
        publisher.verify_draft(canvas, run, "short", "older")
    node["config"]["speed_multiplier"] = 1.1
    with pytest.raises(ValueError):
        publisher.verify_draft(canvas, run, "short", "final")
