from copy import deepcopy

from app.font_tags import describe_font_tags, noonnu_feature_tags
from app.font_registry import font_snapshots
from app.database import SessionLocal
from test_font_registry_and_caption_documents import minimal_font, register_test_font


def test_source_features_and_file_weight_are_searchable_tags():
    tags = describe_font_tags(minimal_font(), weight=700, style="italic", source={"google_fonts": {"category": "Sans Serif", "subsets": ["korean", "latin"]}})
    assert {"고딕", "한글", "라틴", "굵기 700", "굵은 글씨", "이탤릭"} <= set(tags)
    noonnu = noonnu_feature_tags('<span>형태</span><span class="shape">손글씨</span>', [("/index?search=test", "따뜻한"), ("/font_page/1", "관련 폰트")])
    assert noonnu == ["손글씨", "따뜻한"]


def test_tag_edits_preserve_font_bytes_and_render_snapshot(client):
    font = register_test_font(client)
    with SessionLocal() as db:
        before = deepcopy(font_snapshots(db, {font["id"]}))
    response = client.patch(f"/fonts/{font['id']}", json={"tags": [" #손글씨 ", "따뜻한", "손글씨"]})
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["tags"] == ["손글씨", "따뜻한"]
    assert updated["id"] == font["id"]
    assert updated["sha256"] == font["sha256"]
    with SessionLocal() as db:
        assert font_snapshots(db, {font["id"]}) == before
    successor = client.patch(f"/fonts/{font['id']}", json={"size_adjust": 1.1}).json()
    assert successor["tags"] == updated["tags"]
    assert client.patch(f"/fonts/{successor['id']}", json={"tags": ["가" * 41]}).status_code == 422
    assert client.patch(f"/fonts/{successor['id']}", json={"tags": []}).json()["tags"] == []


def test_duplicate_files_keep_both_catalog_names_and_user_tags(client):
    from app.font_registry import register_font
    from app.database import ArtifactRecord
    font = register_test_font(client)
    client.patch(f"/fonts/{font['id']}", json={"tags": ["내 즐겨찾기"]})
    with SessionLocal() as db:
        before = deepcopy(db.get(ArtifactRecord, font["artifact_id"]).metadata_json)
        for source in [{"google_fonts": {"family": "Example", "variant": "400", "category": "Sans Serif"}}, {"noonnu": {"id": 12, "name": "예시 폰트", "variant": "400", "tags": ["귀여운"]}}]:
            registered, created = register_font(db, content=minimal_font(), filename="face.ttf", content_type="font/ttf", display_name=None, license_name="fixture", created_by="test", source_metadata=source)
            assert not created and registered["id"] == font["id"]
        assert {"귀여운", "고딕", "내 즐겨찾기"} <= set(registered["tags"])
        assert [source["name"] for source in registered["catalog_sources"]] == ["Example", "예시 폰트"]
        assert db.get(ArtifactRecord, font["artifact_id"]).metadata_json == before
        db.commit()
