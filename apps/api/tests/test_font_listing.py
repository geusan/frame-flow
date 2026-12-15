from datetime import datetime, timezone

from sqlalchemy.exc import OperationalError

from app.database import FontRecord, SessionLocal
from app.infrastructure.persistence import administration_operations
from test_font_registry_and_caption_documents import register_test_font


def test_large_registry_keeps_order_and_retired_filter_across_batches(client):
    original = register_test_font(client)
    expected = {}
    with SessionLocal() as db:
        for i in reversed(range(550)):
            font = FontRecord(
                id=f"font_batch_{i:04d}", artifact_id=original["artifact_id"], profile_version=i + 2,
                display_name=f"Batch {i // 2:04d}", family_name="Batch", postscript_name="Batch",
                weight=400 if i % 2 == 0 else 700, lifecycle="RETIRED" if i % 5 == 0 else "ACTIVE",
                created_at=datetime(2026, 1, 1, tzinfo=timezone.utc), tags_json=[f"tag-{i}"],
            )
            db.add(font)
            expected[font.id] = font
        db.commit()
    active = client.get('/fonts').json()
    complete = client.get('/fonts', params={"include_retired": True}).json()
    assert len(active) == 441
    assert len(complete) == 551
    assert [font["id"] for font in complete[:-1]] == sorted(expected, key=lambda key: (expected[key].display_name, expected[key].weight, key))
    assert complete[-1]["id"] == original["id"]
    assert all(font["lifecycle"] == "ACTIVE" for font in active)
    assert all(font["artifact_id"] == original["artifact_id"] and font["sha256"] == original["sha256"] for font in complete)
    assert next(font for font in complete if font["id"] == "font_batch_0512")["tags"] == ["tag-512"]
    first = client.get('/fonts/page').json()
    second = client.get('/fonts/page', params={"offset": 12, "limit": 12}).json()
    assert first["total"] == 441 and len(first["items"]) == 12 and first["has_more"]
    assert [f['id'] for f in first['items'] + second['items']] == [f['id'] for f in active[:24]]
    found = client.get('/fonts/page', params={"q": "Batch 0274", "tag": "tag-548", "offset": 10000}).json()
    assert found['total'] == 1 and found['offset'] == 0
    assert found['items'][0]['id'] == 'font_batch_0548'
    assert client.get('/fonts/page', params={"q": "%"}).json()['total'] == 0
    assert client.get('/fonts/page', params={"q": "tag-512"}).json()['items'][0]['id'] == 'font_batch_0512'
    assert client.get('/fonts/page', params={"limit": 101}).status_code == 422
    assert client.get('/fonts/page', params={"language": "unknown"}).status_code == 422
    assert client.get('/fonts/selected', params={"ids": ["missing"] * 101}).status_code == 422
    assert client.get('/fonts/missing').status_code == 404
    facets = client.get('/fonts/facets', params={"include_retired": True}).json()
    assert facets['total'] == 551 and facets['active'] == 441
    assert 'tag-549' in facets['tags']


def test_database_failure_returns_readable_error_with_cors(client, monkeypatch):
    cause = Exception("disk full")
    cause.sqlstate = "53100"
    def fail(*args, **kwargs):
        raise OperationalError("SELECT fonts", {}, cause)
    monkeypatch.setattr(administration_operations, "list_fonts", fail)
    response = client.get('/fonts', headers={"Origin": "http://localhost:3000"})
    assert response.status_code == 503
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"
    assert "저장 공간" in response.json()["detail"]
