from datetime import datetime, timezone

import pytest

from app.database import ArtifactRecord, ReferenceRecord, SessionLocal


@pytest.mark.parametrize("types,total", [("Image", 27), ("Video,FinalVideo", 54), ("Audio", 27)])
def test_artifact_pages_search_and_boundaries(client, types, total):
    with SessionLocal() as db:
        for kind in ("Image", "Video", "FinalVideo", "Audio"):
            for i in range(27):
                db.add(ArtifactRecord(id=f"{kind}_{i:03d}", type=kind, uri="memory://test/item", sha256="0" * 64,
                    created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
                    metadata_json={"filename": f"{kind} clip {i:03d}", "source": "canvas_upload"}))
        db.commit()
    expected = client.get("/artifacts", params={"types": types, "limit": 100}).json()
    collected = []
    for offset in range(0, total, 24):
        response = client.get("/artifacts/page", params={"types": types, "offset": offset})
        assert response.status_code == 200, response.text
        page = response.json()
        assert page["total"] == total and len(page["items"]) <= 24
        assert page["has_more"] == (offset + 24 < total)
        collected.extend(page["items"])
    assert collected == expected
    found = client.get("/artifacts/page", params={"types": types, "q": "CLIP 000", "offset": 240}).json()
    assert found["offset"] == 0 and found["total"] == len(types.split(","))
    assert all(item["filename"].endswith("000") for item in found["items"])
    assert client.get("/artifacts/page", params={"types": types, "q": "canvas_upload"}).json()["total"] == total
    assert client.get("/artifacts/page", params={"types": types, "q": "%"}).json()["items"] == []
    last = client.get("/artifacts/page", params={"types": types, "offset": 9999}).json()
    assert last["offset"] == (total - 1) // 24 * 24 and not last["has_more"]


def test_artifact_search_display_fallbacks(client):
    with SessionLocal() as db:
        db.add_all([
            ArtifactRecord(id="title", type="Image", uri="memory://test/title", sha256="1" * 64, metadata_json={"output": {"title": "A special title"}, "experiment_id": "experiment"}),
            ArtifactRecord(id="fallback", type="Audio", uri="memory://test/fallback", sha256="2" * 64, metadata_json={}),
        ])
        db.commit()
    assert client.get("/artifacts/page", params={"q": "special"}).json()["total"] == 1
    assert client.get("/artifacts/page", params={"q": "generated"}).json()["total"] == 1
    assert client.get("/artifacts/page", params={"types": "Audio", "q": "Audio · fallback"}).json()["total"] == 1


def test_reference_pages_filters_summary_and_thumbnails(client):
    with SessionLocal() as db:
        for i in range(30):
            db.add(ReferenceRecord(id=f"ref_{i:03d}", canonical_url=f"https://example.com/{i}", source_id=str(i),
                title=f"Reference {i:03d}", creator="Alice" if i % 2 else "Bob", duration_ms=1000,
                rights_basis="owned" if i % 2 else "analysis_only", status="processing" if i % 2 else "ready",
                allow_generation_input=i % 2 == 0, created_at=datetime(2026, 1, 1, tzinfo=timezone.utc), metadata_json={}))
            db.add(ArtifactRecord(id=f"thumb_{i:03d}", type="Thumbnail", uri="memory://test/thumb", sha256="0" * 64, metadata_json={"reference_id": f"ref_{i:03d}"}))
        db.commit()
    first = client.get("/references/page").json()
    second = client.get("/references/page", params={"offset": 24}).json()
    assert len(first["items"]) == 24 and first["has_more"]
    assert len(second["items"]) == 6 and not second["has_more"]
    assert first["items"] + second["items"] == client.get("/references").json()
    found = client.get("/references/page", params={"q": "BOB", "rights": "analysis_only", "status": "ready", "offset": 500}).json()
    assert found["offset"] == 0 and found["total"] == 15
    assert found["summary"] == {"total": 30, "ready": 15, "processing": 15, "approved": 15}
    assert all(item["creator"] == "Bob" and item["thumbnail_url"].endswith(f'thumb_{item["id"][-3:]}/content') for item in found["items"])
    empty = client.get("/references/page", params={"q": "%"}).json()
    assert empty["items"] == [] and empty["total"] == 0 and empty["offset"] == 0


@pytest.mark.parametrize("path", ["/artifacts/page", "/references/page"])
def test_page_validation_and_empty_results(client, path):
    page = client.get(path).json()
    assert page["items"] == [] and page["total"] == 0 and not page["has_more"]
    for params in ({"limit": 0}, {"limit": 101}, {"offset": -1}):
        assert client.get(path, params=params).status_code == 422


def test_reference_results_are_linked_by_source_before_pagination(client):
    with SessionLocal() as db:
        for ref, creator, metadata in [
            ("r1", "Rin", {"ingest_batch": "September"}),
            ("r2", "Rina", {"playlist_title": "Basics"}),
        ]:
            db.add(ReferenceRecord(id=ref, canonical_url=f"https://example.com/{ref}", source_id=ref,
                title="Same name", creator=creator, duration_ms=5000, rights_basis="analysis_only",
                status="ready", metadata_json=metadata))
        for key, kind, meta, inputs in [
            ("source", "Video", {"reference_id": "r1"}, []),
            ("original", "ReferenceOriginal", {"reference_id": "r1"}, []),
            ("preview", "ProxyVideo", {"reference_id": "r1"}, []),
            ("old", "ReferenceAnalysis", {}, ["original"]),
            ("recent", "ReferenceAnalysis", {"source_artifact_id": "source"}, ["other"]),
            ("unrelated", "ReferenceAnalysis", {}, ["missing"]),
        ]:
            db.add(ArtifactRecord(id=key, type=kind, uri=f"memory://test/{key}", sha256="a" * 64,
                metadata_json=meta, input_artifact_ids=inputs,
                created_at=datetime(2026, 1, 2 if key == "recent" else 1, tzinfo=timezone.utc)))
        db.commit()
    page = client.get("/references/page?analysis=with&limit=1&creator=Rin&collection=September").json()
    assert page["total"] == 1
    assert page["facets"] == {"creators": ["Rin", "Rina"], "collections": ["Basics", "September"]}
    assert page["items"][0]["preview_artifact_id"] == "preview"
    assert [item["id"] for item in page["items"][0]["analyses"]] == ["recent", "old"]
    assert client.get("/references/page?analysis=without").json()["items"][0]["id"] == "r2"
    assert client.get("/references/page?creator=Rin&collection=Basics").json()["total"] == 0
