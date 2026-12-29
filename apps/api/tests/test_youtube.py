import hashlib
import json
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from sqlalchemy import select

from app.database import SessionLocal, YouTubeSessionRecord
from app.service import create_artifact
from app.youtube import SCOPES


ORIGIN = "http://localhost:3000"
ID = "tEST_vid-01"
SNIPPET = {"title": "A &amp; B", "channelTitle": "채널", "publishedAt": "2026-12-01T00:00:00Z"}
SESSION = "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=xyz"


@pytest.fixture
def google(monkeypatch, client):
    monkeypatch.setenv("YOUTUBE_CLIENT_ID", "example.apps.googleusercontent.com")
    monkeypatch.setenv("YOUTUBE_CLIENT_SECRET", "test-oauth-secret")
    monkeypatch.setenv("YOUTUBE_WEB_ORIGIN", ORIGIN)
    monkeypatch.setenv("API_PUBLIC_BASE_URL", "http://localhost:8000")
    client.headers["origin"] = ORIGIN
    requests = []
    options = {"location": SESSION, "requests": requests, "expires": 3600, "video": {
        "id": ID, "snippet": {**SNIPPET, "channelId": "channel", "categoryId": "22", "tags": ["서울"],
                              "description": "설명\n", "defaultAudioLanguage": "ko"},
        "status": {"privacyStatus": "private", "license": "youtube", "embeddable": False,
                   "selfDeclaredMadeForKids": False, "containsSyntheticMedia": True, "uploadStatus": "processed"},
        "statistics": {"viewCount": "20", "likeCount": "0"},
    }}

    def transport(req):
        requests.append(req)
        path = req.url.path
        if path == "/token":
            fields = parse_qs(req.content.decode())
            assert fields["client_secret"] == ["test-oauth-secret"]
            if fields["grant_type"] == ["refresh_token"]:
                if fields["refresh_token"] == ["refresh-second"]:
                    if options.get("invalid_refresh"):
                        return httpx.Response(400, json={"error": "invalid_grant"})
                    return httpx.Response(200, json={"access_token": "access-second", "expires_in": 3600})
                assert fields["refresh_token"] == ["refresh-private"]
                return httpx.Response(200, json={"access_token": "renewed", "expires_in": 3600})
            assert fields["code_verifier"]
            account = options.get("login", "private")
            return httpx.Response(200, json={"access_token": f"access-{account}", "refresh_token": f"refresh-{account}",
                                             "expires_in": options["expires"], "scope": options.get("scope", " ".join(SCOPES))})
        if path == "/revoke":
            assert b"refresh-" in req.content
            return httpx.Response(200)
        assert req.headers["authorization"] in ("Bearer access-private", "Bearer renewed", "Bearer access-second")
        if req.headers["authorization"] == "Bearer access-second":
            if options.get("unauthorized"):
                return httpx.Response(401)
            if path.endswith("/channels"):
                return httpx.Response(200, json={"items": [{
                    "id": "second", "snippet": {"title": "두 번째", "customUrl": "@second"},
                    "contentDetails": {"relatedPlaylists": {"uploads": "second-list"}},
                }]})
            if path.endswith("/playlistItems"):
                assert req.url.params["playlistId"] == "second-list"
                return httpx.Response(200, json={"items": []})
        if path.endswith("/channels"):
            assert req.url.params["mine"] == "true"
            return httpx.Response(200, json={"items": [{
                "id": options.get("channel_id", "channel"), "snippet": {"title": "작업용", "customUrl": "@test"},
                "statistics": {"hiddenSubscriberCount": True, "subscriberCount": "101", "videoCount": "3"},
                "contentDetails": {"relatedPlaylists": {"uploads": "mine"}},
            }]})
        if path.endswith("/playlistItems"):
            assert req.url.params["playlistId"] == "mine"
            return httpx.Response(200, json={"items": [{"contentDetails": {"videoId": vid}}
                                                      for vid in options.get("ids", [ID])],
                                             "nextPageToken": "next", "prevPageToken": "back"})
        if path.endswith("/search"):
            if options.get("quota"):
                return httpx.Response(403, json={"message": "raw-token"})
            return httpx.Response(200, json={"items": [{"id": {"videoId": ID}, "snippet": SNIPPET}], "nextPageToken": "next"})
        if path.startswith("/upload/"):
            if req.method == "POST":
                return httpx.Response(200, headers={"location": options["location"]})
            assert str(req.url) == SESSION and req.method == "PUT"
            return httpx.Response(201, json={"id": ID, "status": {"privacyStatus": "private"}})
        if path.endswith("/videos"):
            if req.method == "PUT":
                changes = json.loads(req.content)
                for part in req.url.params["part"].split(","):
                    options["video"][part].update(changes[part])
                return httpx.Response(200, json={"id": ID, **{key: options["video"][key] for key in changes}})
            return httpx.Response(200, json={"items": [options["video"], *options.get("extra", [])]})
        raise AssertionError(path)

    original = httpx.Client
    monkeypatch.setattr(httpx, "Client", lambda **kw: original(transport=httpx.MockTransport(transport), **kw))
    return options


def begin(client):
    result = client.post("/youtube/connect")
    assert result.status_code == 200
    assert "HttpOnly" in result.headers["set-cookie"]
    auth = urlparse(result.json()["url"])
    assert auth.hostname == "accounts.google.com"
    query = parse_qs(auth.query)
    assert query["redirect_uri"] == ["http://localhost:8000/youtube/callback"]
    assert query["scope"][0].split() == list(SCOPES)
    assert query["code_challenge_method"] == ["S256"]
    assert "test-oauth-secret" not in result.text
    return query["state"][0]


def connect(client):
    result = client.get("/youtube/callback", params={"state": begin(client), "code": "test-code"}, follow_redirects=False)
    assert result.headers["location"] == f"{ORIGIN}/settings?youtube=connected#youtube-accounts"
    assert "HttpOnly" in result.headers["set-cookie"]
    assert "private" not in result.headers["set-cookie"]


def test_youtube_setup_and_csrf(client, monkeypatch):
    monkeypatch.setenv("YOUTUBE_WEB_ORIGIN", ORIGIN)
    client.headers["origin"] = ORIGIN
    assert not client.get("/youtube/status").json()["configured"]
    assert client.post("/youtube/connect").status_code == 503
    assert client.post("/youtube/connect", headers={"origin": "http://localhost:3456"}).status_code == 403
    assert client.get("/youtube/search?q=x").status_code == 401


def test_oauth_state_cookies_refresh_and_disconnect(google, client):
    state = begin(client)
    for bad in ["other", state]:
        failed = client.get("/youtube/callback", params={"state": bad, "code": "fake"}, follow_redirects=False)
        assert failed.headers["location"].endswith("/settings?youtube=expired#youtube-accounts")
    assert not google["requests"]
    google["expires"] = 1
    connect(client)
    result = client.get("/youtube/status")
    assert result.json()["channel"] == {"id": "channel", "title": "작업용"}
    assert "private" not in result.text
    with SessionLocal() as db:
        row = db.scalar(select(YouTubeSessionRecord))
        cookie = client.cookies["frameflow_yt"]
        assert row.id == hashlib.sha256(cookie.encode()).hexdigest()
        assert "private" not in row.encrypted_credentials and "renewed" not in row.encrypted_credentials
    assert client.get("/youtube/search?q=test").is_success
    assert google["requests"][-1].headers["authorization"] == "Bearer renewed"
    assert client.delete("/youtube/connection").json() == {"revoked": True}
    assert "frameflow_yt" not in client.cookies
    with SessionLocal() as db:
        assert db.scalar(select(YouTubeSessionRecord)) is None
    assert client.get("/youtube/search?q=x").status_code == 401


def test_search_and_lookup(google, client):
    connect(client)
    data = client.get("/youtube/search?q=sea&order=date&page=more&mine=true").json()
    assert data == {"items": [{"id": ID, "title": "A & B", "published": "2026-12-01", "channel": "채널"}], "next": "next"}
    query = google["requests"][-1].url.params
    assert query["channelId"] == "channel"
    assert query["type"] == "video" and query["pageToken"] == "more" and query["order"] == "date"
    assert client.get("/youtube/videos", params={"ids": ID}).json()["items"][0]["id"] == ID
    assert client.get("/youtube/videos?ids=invalid").status_code == 422
    google["quota"] = True
    result = client.get("/youtube/search?q=sea")
    assert result.status_code == 403 and "raw-token" not in result.text


def video(kind="Video", **metadata):
    with SessionLocal() as db:
        artifact = create_artifact(db, kind, content_type="video/mp4", content=b"test-video", metadata=metadata)
        db.commit()
        return artifact.id


def test_upload_streams_selected_artifact_and_checks_metadata(google, client):
    connect(client)
    payload = dict(channel_id="channel", artifact_id=video("FinalVideo"), title="영상", description="설명",
                   made_for_kids=False, synthetic=True, rights_confirmed=True)
    for invalid in [dict(rights_confirmed=False), dict(title="<script>"), dict(description="한"*1667),
                    dict(artifact_id=video("Image")), dict(artifact_id=video(source_url="https://youtube.com")),
                    dict(privacy="unknown"), dict(url="https://example.com/x")]:
        assert client.post("/youtube/uploads", json=payload | invalid).status_code == 422
    assert client.post("/youtube/uploads", json=payload | {"channel_id": "other"}).status_code == 409
    assert not any(r.url.path.startswith("/upload/") for r in google["requests"])
    google["location"] = "https://www.googleapis.com.evil.test/upload"
    assert client.post("/youtube/uploads", json=payload).status_code == 502
    google["location"] = SESSION
    response = client.post("/youtube/uploads", json=payload)
    assert response.status_code == 201 and response.json() == {"id": ID, "privacy": "private"}
    init, stream = google["requests"][-2:]
    assert init.url.params["uploadType"] == "resumable"
    assert json.loads(init.content) == {
        "snippet": {"title": "영상", "description": "설명"},
        "status": {"privacyStatus": "private", "selfDeclaredMadeForKids": False, "containsSyntheticMedia": True},
    }
    assert stream.content == b"test-video" and stream.headers["Content-Length"] == "10"


def test_session_expiry_and_browser_isolation(google, client):
    from datetime import timedelta
    from app.domain import utc_now

    connect(client)
    previous = client.cookies["frameflow_yt"]
    client.cookies.clear()
    assert client.get("/youtube/status").json()["channel"] is None
    assert client.get("/youtube/search?q=test").status_code == 401
    with SessionLocal() as db:
        row = db.scalar(select(YouTubeSessionRecord))
        row.created_at = utc_now() - timedelta(days=31)
        db.commit()
    client.cookies.set("frameflow_yt", previous, path="/youtube")
    assert client.get("/youtube/search?q=test").status_code == 401
    assert client.get("/youtube/status").json()["channel"] is None
    with SessionLocal() as db:
        assert db.scalar(select(YouTubeSessionRecord)) is None


def test_owner_uploads_private_order_and_pagination(google, client):
    assert client.get("/youtube/channel?channel_id=channel").status_code == 401
    connect(client)
    assert client.get("/youtube/status").json()["can_edit"] is True
    assert client.get("/youtube/channel?channel_id=other").status_code == 409
    google["ids"] = ["other_vid00", "own_video00", ID]
    google["extra"] = [
        {"id": "other_vid00", "snippet": {"channelId": "other"}},
        {**google["video"], "id": "own_video00", "status": {"privacyStatus": "unlisted"}},
    ]
    data = client.get("/youtube/channel?channel_id=channel&page=more").json()
    assert data["handle"] == "@test" and data["subscribers"] is None and data["public_videos"] == "3"
    assert data["next"] == "next" and data["previous"] == "back"
    assert [v["id"] for v in data["items"]] == ["own_video00", ID]
    assert [v["privacy"] for v in data["items"]] == ["unlisted", "private"]
    assert data["items"][1]["comments"] is None and data["items"][1]["likes"] == "0"
    assert google["requests"][-2].url.params["pageToken"] == "more"
    assert google["requests"][-1].url.params["id"] == ",".join(google["ids"])
    google["ids"] = []
    assert not client.get("/youtube/channel?channel_id=channel").json()["items"]
    assert google["requests"][-1].url.path.endswith("/playlistItems")
    data = client.get("/youtube/channel", params={"channel_id": "channel", "q": "서울", "page": "older"}).json()
    assert [v["id"] for v in data["items"]] == [ID]
    search = google["requests"][-2].url.params
    assert search["forMine"] == "true" and search["q"] == "서울" and search["pageToken"] == "older"


def edit_payload(client):
    item = client.get("/youtube/channel?channel_id=channel").json()["items"][0]
    return {"channel_id": "channel", **{key: item[key] for key in ("title", "description", "privacy", "revision")}}


def test_edit_updates_only_changed_parts_and_keeps_latest_settings(google, client):
    connect(client)
    payload = edit_payload(client)
    url = f"/youtube/videos/{ID}"
    google["video"]["statistics"]["viewCount"] = "25"
    google["video"]["snippet"]["tags"] = ["새 태그"]
    data = client.put(url, json=payload | {"title": "새 제목"}).json()
    assert data["title"] == "새 제목" and data["views"] == "25"
    request = google["requests"][-1]
    assert request.url.params["part"] == "snippet"
    assert json.loads(request.content) == {"id": ID, "snippet": {
        "title": "새 제목", "description": "설명\n", "categoryId": "22", "tags": ["새 태그"], "defaultAudioLanguage": "ko",
    }}
    assert client.put(url, json=payload | {"privacy": "public"}).status_code == 409
    updated = edit_payload(client) | {"privacy": "unlisted"}
    assert client.put(url, json=updated).json()["privacy"] == "unlisted"
    request = google["requests"][-1]
    assert request.url.params["part"] == "status"
    assert json.loads(request.content) == {"id": ID, "status": {
        "privacyStatus": "unlisted", "license": "youtube", "embeddable": False,
        "selfDeclaredMadeForKids": False, "containsSyntheticMedia": True,
    }}


def test_edit_rejects_wrong_owner_scheduled_and_invalid_input(google, client):
    connect(client)
    google["video"]["status"]["publishAt"] = "2030-01-01T00:00:00Z"
    url = f"/youtube/videos/{ID}"
    payload = edit_payload(client) | {"privacy": "public"}
    for invalid in [{"title": " "}, {"privacy": "bad"}, {"description": "한"*1667}, {"tags": ["tag"]}]:
        assert client.put(url, json=payload | invalid).status_code == 422
    assert client.put(url, json=payload).status_code == 409
    assert client.put(url, json=payload | {"channel_id": "other"}).status_code == 409
    google["video"]["snippet"]["channelId"] = "other"
    assert client.put(url, json=payload).status_code == 403
    google["channel_id"] = "other"
    assert client.put(url, json=payload).status_code == 409
    assert not any(r.method == "PUT" for r in google["requests"])


def test_channel_management_requires_consent(google, client):
    google["scope"] = "https://www.googleapis.com/auth/youtube.readonly"
    result = client.get("/youtube/callback", params={"state": begin(client), "code": "fake"}, follow_redirects=False)
    assert result.headers["location"].endswith("/settings?youtube=permissions#youtube-accounts")
    assert client.get("/youtube/status").json()["channel"] is None


def test_multiple_accounts_select_upload_and_disconnect(google, client):
    connect(client)
    first_cookie = client.cookies["frameflow_yt"]
    google["login"] = "second"
    connect(client)
    assert client.cookies["frameflow_yt"] != first_cookie
    current = client.get("/youtube/status")
    assert [c["id"] for c in current.json()["channels"]] == ["second", "channel"]
    assert current.json()["channel"]["id"] == "second"
    assert "refresh-" not in current.text and "access-" not in current.text
    assert client.get("/youtube/channel?channel_id=second").json()["items"] == []
    assert client.get("/youtube/channel?channel_id=channel").status_code == 409
    assert client.get("/youtube/videos", params={"ids": ID, "channel_id": "channel"}).status_code == 409
    assert client.get("/youtube/search?q=x").status_code == 409
    assert client.delete("/youtube/connection").status_code == 404
    assert client.post("/youtube/connection/select?channel_id=missing").status_code == 404
    assert client.delete("/youtube/connection?channel_id=missing").status_code == 404
    payload = dict(channel_id="channel", artifact_id=video(), title="소유 확인",
                   made_for_kids=False, synthetic=True, rights_confirmed=True)
    assert client.post("/youtube/uploads", json=payload).status_code == 409
    assert not any(r.url.path.startswith("/upload/") for r in google["requests"])
    calls = len(google["requests"])
    selected = client.post("/youtube/connection/select?channel_id=channel").json()
    assert [c["id"] for c in selected["channels"]] == ["channel", "second"]
    assert len(google["requests"]) == calls
    assert client.post("/youtube/uploads", json=payload).is_success
    assert google["requests"][-1].headers["authorization"] == "Bearer access-private"
    assert client.get("/youtube/status").json()["channel"]["id"] == "channel"
    assert client.delete("/youtube/connection?channel_id=second").json() == {"revoked": True}
    assert google["requests"][-1].content == b"token=refresh-second"
    assert client.get("/youtube/status").json()["channel"]["id"] == "channel"
    assert "frameflow_yt" in client.cookies
    assert client.delete("/youtube/connection?channel_id=channel").is_success
    assert "frameflow_yt" not in client.cookies


def test_multiple_accounts_reconnect_and_browser_isolation(google, client):
    connect(client)
    old_cookie = client.cookies["frameflow_yt"]
    google["login"] = "second"
    connect(client)
    connect(client)
    with SessionLocal() as db:
        rows = db.scalars(select(YouTubeSessionRecord)).all()
        assert len(rows) == 2 and rows[0].browser_id == rows[1].browser_id
    current_cookie = client.cookies["frameflow_yt"]
    client.cookies.clear()
    client.cookies.set("frameflow_yt", old_cookie, path="/youtube")
    assert client.get("/youtube/status").json()["channels"] == []
    assert client.post("/youtube/connection/select?channel_id=second").status_code == 404
    assert client.delete("/youtube/connection?channel_id=channel").status_code == 404
    client.cookies.clear()
    client.cookies.set("frameflow_yt", current_cookie, path="/youtube")
    assert client.delete("/youtube/connection?channel_id=second").is_success
    assert client.get("/youtube/status").json()["channel"]["id"] == "channel"


@pytest.mark.parametrize("reason", ["invalid_refresh", "unauthorized"])
def test_invalid_grant_does_not_disconnect_other_channels(google, client, reason):
    connect(client)
    google["login"] = "second"
    google["expires"] = 1 if reason == "invalid_refresh" else 3600
    connect(client)
    google[reason] = True
    assert client.get("/youtube/channel?channel_id=second").status_code == 401
    status = client.get("/youtube/status").json()
    assert [item["id"] for item in status["channels"]] == ["channel"]
    assert client.get("/youtube/channel?channel_id=channel").is_success


def test_rejected_new_login_keeps_existing_channel(google, client):
    connect(client)
    original = client.cookies["frameflow_yt"]
    google.update(login="second", unauthorized=True)
    result = client.get("/youtube/callback", params={"state": begin(client), "code": "bad"}, follow_redirects=False)
    assert result.headers["location"].endswith("/settings?youtube=expired#youtube-accounts")
    assert client.cookies["frameflow_yt"] == original
    assert client.get("/youtube/status").json()["channel"]["id"] == "channel"
