from urllib.parse import parse_qs, unquote, urlsplit

from app.database import SessionLocal
from app.service import create_artifact
from app.storage import S3CompatibleObjectStorage, StorageSettings, artifact_attachment


def test_image_download_preserves_upload_name_and_preview(client):
    data = b"\x89PNG\r\n\x1a\nimage"
    uploaded = client.post(
        "/artifacts/upload", files={"file": ("첫 장면.png", data, "image/png")}
    ).json()
    path = f"/artifacts/{uploaded['artifact_id']}/content"
    preview = client.get(path)
    download = client.get(path, params={"download": "true"})
    assert preview.content == download.content == data
    assert "content-disposition" not in preview.headers
    assert download.headers["content-type"] == "image/png"
    disposition = download.headers["content-disposition"]
    assert disposition.startswith("attachment;")
    assert unquote(disposition.split("filename*=UTF-8''")[1]) == "첫 장면.png"


def test_video_download_keeps_byte_ranges_and_uses_media_extension(client):
    with SessionLocal() as db:
        video = create_artifact(db, "FinalVideo", content=b"video-bytes", content_type="video/mp4")
        db.commit()
        path = f"/artifacts/{video.id}/content"
        expected = f'attachment; filename="{video.id}.mp4"'
    for download in (False, True):
        response = client.get(path, params={"download": download}, headers={"Range": "bytes=2-5"})
        assert response.status_code == 206
        assert response.content == b"deo-"
        assert response.headers["content-range"] == "bytes 2-5/11"
        assert response.headers.get("content-disposition") == (expected if download else None)


def test_storage_redirect_signs_attachment_only_for_downloads(client, monkeypatch):
    with SessionLocal() as db:
        image = create_artifact(db, "Image", content=b"image", content_type="image/png")
        db.commit()
        path = f"/artifacts/{image.id}/content"
        expected = f'attachment; filename="{image.id}.png"'
    monkeypatch.setenv("STORAGE_PROVIDER", "minio")
    storage = S3CompatibleObjectStorage(StorageSettings.from_env())
    monkeypatch.setattr(
        "app.infrastructure.persistence.artifact_operations.get_artifact_storage",
        lambda *args: storage,
    )
    for download in (False, True):
        response = client.get(path, params={"download": download}, follow_redirects=False)
        assert response.status_code == 307
        params = parse_qs(urlsplit(response.headers["location"]).query)
        assert "X-Amz-Signature" in params
        assert params.get("response-content-disposition") == ([expected] if download else None)


def test_download_name_cannot_override_type_or_inject_headers():
    header = artifact_attachment("art_example", "image/png", '../nested\\image"\r\n.exe')
    assert unquote(header) == """attachment; filename="art_example.png"; filename*=UTF-8''image-.png"""
