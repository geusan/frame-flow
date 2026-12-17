from copy import deepcopy
from datetime import datetime, timedelta, timezone

import pytest

from app.database import ArtifactEdgeRecord, ArtifactRecord, AssetLibraryRecord, SessionLocal


def seed(rows):
    with SessionLocal() as db:
        for i, (key, kind, metadata) in enumerate(rows):
            db.add(ArtifactRecord(id=key, type=kind, uri=f"memory://library/{key}", sha256="a" * 64,
                metadata_json=metadata, input_artifact_ids=[], created_at=datetime(2026, 1, 1, tzinfo=timezone.utc) + timedelta(seconds=i)))
        db.commit()


def page(client, **params):
    response = client.get("/asset-library/page", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def change(client, ids, **changes):
    response = client.patch("/asset-library/items", json={"artifact_ids": ids, "changes": changes})
    assert response.status_code == 200, response.text
    return response.json()


def test_classification_is_evidence_based_and_separate_from_selection(client):
    seed([
        ("original", "Video", {"source": "canvas_upload", "duration_ms": 3000}),
        ("clip", "Video", {"output_role": "video_segment", "start_seconds": 12.5, "duration_ms": 6000}),
        ("frame", "Image", {"capture": {"timestamp_ms": 1600}}),
        ("speech", "Audio", {"output_role": "speech_segment", "start_seconds": 0, "duration_ms": 3000}),
        ("unknown", "Video", {"duration_ms": 180000, "source": "node_executor_registry"}),
        ("legacy", "FinalVideo", {}),
    ])
    items = {a["id"]: a for a in page(client)["items"]}
    assert items["original"]["role"] == "source"
    assert items["original"]["extent"] == "unknown"  # Length is never evidence of completeness.
    assert items["unknown"]["role"] == items["unknown"]["extent"] == "unknown"
    assert items["clip"]["extent"] == "segment" and items["clip"]["start_seconds"] == 12.5
    assert items["frame"]["extent"] == "frame" and items["frame"]["start_seconds"] == 1.6
    assert items["speech"]["extent"] == "segment"
    assert [a["id"] for a in page(client, view="results")["items"]] == ["legacy"]
    change(client, ["clip"], preferred=True)
    assert {a["id"] for a in page(client, view="results")["items"]} == {"clip", "legacy"}
    assert page(client, view="results", extent="segment")["items"][0]["id"] == "clip"


def test_sidecars_preserve_artifact_bytes_metadata_and_lineage(client):
    seed([("source", "Audio", {}), ("child", "Audio", {"source": "generated", "immutable": True})])
    with SessionLocal() as db:
        db.add(ArtifactEdgeRecord(id="edge", parent_artifact_id="source", child_artifact_id="child", role="source_speech", ordinal=0))
        db.commit()
        before = deepcopy({key: getattr(db.get(ArtifactRecord, "child"), key) for key in ("metadata_json", "uri", "sha256", "input_artifact_ids")})
    change(client, ["child"], title="최종 나레이션", role="result", preferred=True, tags=["  뉴스 ", "뉴스"], archived=True)
    assert page(client)["total"] == 1
    archived = page(client, view="archived")["items"][0]
    assert archived["title"] == "최종 나레이션" and archived["tags"] == ["뉴스"]
    assert archived["parent_count"] == 1
    detail = client.get("/asset-library/items/child").json()
    assert detail["related"][0]["asset"]["id"] == "source"
    assert detail["related"][0]["relation"] == "source_speech"
    change(client, ["child"], archived=False)
    assert page(client, view="results")["total"] == 1
    with SessionLocal() as db:
        assert before == {key: getattr(db.get(ArtifactRecord, "child"), key) for key in before}
        assert db.get(ArtifactEdgeRecord, "edge").parent_artifact_id == "source"


def test_grouping_precedes_pagination_and_search_finds_hidden_members(client):
    seed([(f"asset-{i}", "Image", {"filename": "needle" if i == 0 else f"Image {i}"}) for i in range(30)])
    response = client.post("/asset-library/stacks", json={"artifact_ids": [f"asset-{i}" for i in range(26)], "name": "후보", "kind": "variants"})
    assert response.status_code == 201, response.text
    stack_id = response.json()["id"]
    grouped = page(client, limit=2)
    assert grouped["total"] == 5 and grouped["asset_total"] == 30
    ids = []
    for offset in (0, 2, 4):
        ids.extend(a["id"] for a in page(client, offset=offset, limit=2)["items"])
    assert len(ids) == len(set(ids)) == 5
    assert page(client, q="needle")["items"][0]["id"] == "asset-0"
    assert page(client, q="needle")["items"][0]["stack_size"] == 26
    assert page(client, grouped=False)["total"] == 30
    assert page(client, stack_id=stack_id)["total"] == 26
    change(client, ["asset-0"], preferred=True)
    change(client, ["asset-1"], preferred=True)
    assert [a["id"] for a in page(client, view="results")["items"]] == ["asset-1"]
    change(client, ["asset-1"], archived=True)
    assert page(client, view="results")["total"] == 0
    assert page(client, q="needle")["items"][0]["id"] == "asset-0"
    assert page(client, offset=999)["offset"] == 0


def test_collections_and_saved_filters_span_media_and_update_live(client):
    seed([("video", "Video", {}), ("image", "Image", {}), ("audio", "Audio", {})])
    collection = client.post("/asset-library/collections", json={"name": "뉴스 프로젝트"}).json()
    change(client, ["video", "image", "audio"], add_collection_id=collection["id"], add_tags=["뉴스"])
    assert page(client, collection_id=collection["id"])["total"] == 3
    assert page(client, collection_id=collection["id"], types="Audio")["total"] == 1
    smart = client.post("/asset-library/collections", json={"name": "뉴스 결과", "filters": {"tag": "뉴스", "view": "results"}}).json()
    assert page(client, collection_id=smart["id"])["total"] == 0
    change(client, ["video"], preferred=True)
    assert page(client, collection_id=smart["id"])["total"] == 1
    change(client, ["audio"], role="result")
    assert page(client, collection_id=smart["id"])["total"] == 2
    assert page(client, q="뉴스")["total"] == 3
    change(client, ["audio"], remove_collection_id=collection["id"])
    assert page(client, collection_id=collection["id"])["total"] == 2
    assert client.delete(f'/asset-library/collections/{collection["id"]}').status_code == 204
    assert page(client)["total"] == 3


def test_batch_is_atomic_and_rejects_invalid_ids_and_commands(client):
    seed([("a", "Video", {}), ("b", "Image", {}), ("private", "MetadataJSON", {})])
    response = client.patch("/asset-library/items", json={"artifact_ids": ["a", "missing"], "changes": {"archived": True}})
    assert response.status_code == 404
    assert page(client)["total"] == 2
    with SessionLocal() as db:
        assert db.get(AssetLibraryRecord, "a") is None
    for changes in ({"role": "invalid"}, {"archived": None}, {"producer_node_run_id": "changed"}, {"tags": ["x" * 65]}):
        assert client.patch("/asset-library/items", json={"artifact_ids": ["a"], "changes": changes}).status_code == 422
    assert client.patch("/asset-library/items", json={"artifact_ids": ["private"], "changes": {"archived": True}}).status_code == 422
    assert client.post("/asset-library/stacks", json={"artifact_ids": ["a", "b"], "name": "mixed"}).status_code == 422
    for params in ({"types": "MetadataJSON"}, {"view": "bad"}, {"limit": 101}, {"offset": -1}):
        assert client.get("/asset-library/page", params=params).status_code == 422


def test_manual_classification_can_be_reset_and_tag_updates_do_not_drop_other_tags(client):
    seed([("clip", "Video", {"output_role": "video_segment"})])
    change(client, ["clip"], role="result", extent="full", tags=["one"])
    change(client, ["clip"], add_tags=["two", "one"])
    assert page(client)["items"][0]["tags"] == ["one", "two"]
    change(client, ["clip"], role=None, extent=None, title="", tags=[])
    item = page(client)["items"][0]
    assert item["role"] == "intermediate" and item["extent"] == "segment"
    assert item["tags"] == []
    change(client, ["clip"], tags=[f"tag-{i}" for i in range(30)])
    response = client.patch("/asset-library/items", json={"artifact_ids": ["clip"], "changes": {"add_tags": ["overflow"], "archived": True}})
    assert response.status_code == 422
    assert len(page(client)["items"][0]["tags"]) == 30
