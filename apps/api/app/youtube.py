"""YouTube Data API for the studio. Independent from the reference importer's cookies."""
from __future__ import annotations

import base64
import hashlib
import html
import json
import os
import re
import secrets
import time
from dataclasses import dataclass
from typing import Any, Literal
from urllib.parse import urlencode, urlsplit

import httpx
from botocore.exceptions import BotoCoreError
from cryptography.fernet import Fernet, InvalidToken
from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator

from .domain import ArtifactResponse
from .infrastructure.persistence import youtube_sessions as sessions
from .storage import StorageError, get_artifact_storage, storage_location

API = "https://www.googleapis.com/youtube/v3"
TOKEN = "https://oauth2.googleapis.com/token"
SCOPES = ("https://www.googleapis.com/auth/youtube.force-ssl",)
LEGACY_SCOPES = ("https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/youtube.upload")
VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
FLOW_SECONDS = 600
RECONNECT = "YouTube 계정을 다시 연결해 주세요."
CHECK_UPLOAD = "업로드 결과를 확인할 수 없습니다. 다시 시도하기 전에 YouTube Studio에서 확인해 주세요."


class YouTubeError(Exception):
    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


class VideoMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid")
    channel_id: str = Field(min_length=1, max_length=128)
    title: str = Field(min_length=1, max_length=100, pattern=r"^[^<>]+$")
    description: str = Field(max_length=5000, pattern=r"^[^<>]*$")
    privacy: Literal["private", "unlisted", "public"]

    @field_validator("title")
    @classmethod
    def check_title(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("제목을 입력해 주세요.")
        return value

    @field_validator("description")
    @classmethod
    def check_size(cls, value: str) -> str:
        if len(value.encode()) > 5000:
            raise ValueError("설명은 UTF-8 기준 5,000바이트 이내로 입력해 주세요.")
        return value


class VideoEdit(VideoMetadata):
    revision: str = Field(pattern=r"^[a-f0-9]{64}$")


class Upload(VideoMetadata):
    model_config = ConfigDict(str_strip_whitespace=True)
    artifact_id: str = Field(min_length=1, max_length=64)
    description: str = Field(default="", max_length=5000, pattern=r"^[^<>]*$")
    privacy: Literal["private", "unlisted", "public"] = "private"
    made_for_kids: StrictBool
    synthetic: StrictBool
    rights_confirmed: StrictBool

    @field_validator("rights_confirmed")
    @classmethod
    def require_rights(cls, confirmed: bool) -> bool:
        if not confirmed:
            raise ValueError("영상의 업로드 권한을 확인해 주세요.")
        return confirmed


def _digest(value: str) -> bytes:
    return base64.urlsafe_b64encode(hashlib.sha256(value.encode()).digest())


def _json(response: httpx.Response) -> dict:
    try:
        data = response.json()
        if isinstance(data, dict):
            return data
    except ValueError:
        pass
    raise YouTubeError("YouTube 응답을 읽을 수 없습니다.")


def _videos(data: dict, search: bool) -> list[dict]:
    results = []
    for item in data.get("items") or []:
        vid = item.get("id")
        if search and isinstance(vid, dict):
            vid = vid.get("videoId")
        if not isinstance(vid, str) or not VIDEO_ID.fullmatch(vid):
            continue
        snippet = item.get("snippet") or {}
        title = snippet.get("title")
        if not title:
            continue
        results.append({
            "id": vid,
            "title": html.unescape(title) if search else title,
            "channel": snippet.get("channelTitle", ""),
            "published": snippet.get("publishedAt", "")[:10],
        })
    return results


def _thumbnail(snippet: dict) -> str:
    thumbnails = snippet.get("thumbnails") or {}
    for size in ("medium", "default", "high"):
        url = thumbnails.get(size, {}).get("url", "")
        if url.startswith(("https://i.ytimg.com/", "https://yt3.ggpht.com/", "https://yt3.googleusercontent.com/")):
            return url
    return ""


def _owned_video(item: dict, owner: str) -> dict:
    snippet = item.get("snippet") or {}
    status = item.get("status") or {}
    statistics = item.get("statistics") or {}
    if snippet.get("channelId") != owner:
        raise YouTubeError("이 채널에서 관리할 수 없는 영상입니다.", 403)
    if not snippet.get("title") or status.get("privacyStatus") not in ("public", "unlisted", "private"):
        raise YouTubeError("YouTube 영상 정보를 확인할 수 없습니다.")
    editable = {
        "title": snippet["title"], "description": snippet.get("description", ""),
        "privacy": status["privacyStatus"], "scheduled": status.get("publishAt", ""),
    }
    # View and like counts can change while a user edits. Compare only editable data.
    revision = hashlib.sha256(json.dumps(editable, sort_keys=True).encode()).hexdigest()
    return {
        **editable, "id": item["id"], "revision": revision, "published": snippet.get("publishedAt", "")[:10],
        "thumbnail": _thumbnail(snippet), "views": statistics.get("viewCount"), "likes": statistics.get("likeCount"),
        "comments": statistics.get("commentCount"),
    }


def _changes(item: dict, edit: VideoEdit) -> dict:
    current = _owned_video(item, edit.channel_id)
    if current["revision"] != edit.revision:
        raise YouTubeError("영상 정보가 변경되었습니다. 목록을 새로고침한 뒤 다시 편집해 주세요.", 409)
    # videos.update replaces each submitted part. Carry forward writable fields from
    # the latest read, preserving tags, languages and audience settings.
    changes = {}
    if (current["title"], current["description"]) != (edit.title, edit.description):
        snippet = item["snippet"]
        if not snippet.get("categoryId"):
            raise YouTubeError("영상 카테고리를 확인할 수 없어 저장하지 않았습니다.", 409)
        keep = ("categoryId", "tags", "defaultLanguage", "defaultAudioLanguage")
        changes["snippet"] = {key: snippet[key] for key in keep if key in snippet}
        changes["snippet"].update(title=edit.title, description=edit.description)
    if current["privacy"] != edit.privacy:
        if current["scheduled"]:
            raise YouTubeError("예약 영상의 공개 범위는 YouTube Studio에서 변경해 주세요.", 409)
        status = item["status"]
        keep = ("license", "embeddable", "publicStatsViewable", "selfDeclaredMadeForKids", "containsSyntheticMedia")
        changes["status"] = {key: status[key] for key in keep if key in status}
        changes["status"]["privacyStatus"] = edit.privacy
    return changes


@dataclass
class _Grant:
    row_id: str
    sealed: str
    credentials: dict

    @property
    def channel(self) -> dict:
        return self.credentials["channel"]


class YouTube:
    def __init__(self, http: httpx.Client, session_id: str):
        self.http = http
        self.session_id = session_id
        self._current: _Grant | None = None
        self.client_id = os.getenv("YOUTUBE_CLIENT_ID", "").strip()
        self.secret = os.getenv("YOUTUBE_CLIENT_SECRET", "").strip()
        self.origin = (os.getenv("YOUTUBE_WEB_ORIGIN") or f"http://localhost:{os.getenv('WEB_PORT') or '3000'}").rstrip("/")
        self.redirect = os.getenv("API_PUBLIC_BASE_URL", "http://localhost:8000").rstrip("/") + "/youtube/callback"
        self.configured = bool(self.client_id and self.secret)

    def _cipher(self, purpose: str) -> Fernet:
        if not self.configured:
            raise YouTubeError("서버에 YouTube OAuth 클라이언트를 설정해 주세요.", 503)
        return Fernet(_digest(f"frameflow.youtube.{purpose}.{self.client_id}.{self.secret}"))

    def _request(self, method: str, url: str, **kwargs: Any) -> httpx.Response:
        uploading = method == "PUT" and url != API + "/videos"
        try:
            result = self.http.request(method, url, **kwargs)
        except httpx.HTTPError:
            raise YouTubeError(CHECK_UPLOAD if uploading else "YouTube에 연결할 수 없습니다.") from None
        if result.is_success:
            return result
        # Never forward provider bodies, bearer tokens or upload session URLs.
        if result.status_code == 401 and url != TOKEN:
            self._invalidate_current()
            raise YouTubeError(RECONNECT, 401)
        if url == TOKEN and _json(result).get("error") == "invalid_grant":
            raise YouTubeError(RECONNECT, 401)
        if result.status_code in (403, 429):
            raise YouTubeError("YouTube 권한, API 사용 설정과 할당량을 확인해 주세요.", result.status_code)
        if result.status_code == 400:
            raise YouTubeError("YouTube가 요청을 거절했습니다. 입력값과 계정 설정을 확인해 주세요.", 400)
        raise YouTubeError(CHECK_UPLOAD if uploading else "YouTube 요청에 실패했습니다.")

    def authorize(self) -> tuple[str, str]:
        state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        browser = _digest(self.session_id).decode()
        cookie = self._cipher("flow").encrypt(f"{state}.{verifier}.{browser}".encode()).decode()
        query = urlencode({
            "client_id": self.client_id, "redirect_uri": self.redirect,
            "response_type": "code", "scope": " ".join(SCOPES),
            "access_type": "offline", "prompt": "consent select_account",
            "state": state, "code_challenge": _digest(verifier).decode().rstrip("="),
            "code_challenge_method": "S256",
        })
        return "https://accounts.google.com/o/oauth2/v2/auth?" + query, cookie

    def _token(self, *, can_edit: bool = True, **params: str) -> dict:
        data = _json(self._request("POST", TOKEN, data={
            "client_id": self.client_id, "client_secret": self.secret, **params,
        }))
        required = SCOPES if can_edit else LEGACY_SCOPES
        if not data.get("access_token") or ("scope" in data and not set(required) <= set(data["scope"].split())):
            raise YouTubeError("YouTube 채널 관리 권한을 확인하고 다시 연결해 주세요.", 403)
        return {
            "can_edit": can_edit,
            "access": data["access_token"], "refresh": data.get("refresh_token") or params.get("refresh_token"),
            "expires": time.time() + int(data.get("expires_in", 3600)) - 60,
        }

    def _get(self, path: str, token: str, **params: str) -> dict:
        return _json(self._request("GET", API + path, headers={"Authorization": f"Bearer {token}"},
                                  params={"part": "snippet", **params}))

    def _channel(self, token: str, *, overview: bool = False) -> dict:
        parts = "snippet,statistics,contentDetails" if overview else "snippet"
        items = self._get("/channels", token, mine="true", part=parts, maxResults="1").get("items")
        if not items:
            raise YouTubeError("연결할 YouTube 채널이 없습니다.", 404)
        return items[0]

    def _owner(self, credentials: dict, expected: str, *, overview: bool = False) -> dict:
        channel = self._channel(credentials["access"], overview=overview)
        if channel["id"] != expected or credentials["channel"]["id"] != expected:
            raise YouTubeError("연결된 채널이 변경되었습니다. 새로고침 후 다시 확인해 주세요.", 409)
        return channel

    def _seal(self, credentials: dict) -> str:
        return self._cipher("session").encrypt(json.dumps(credentials).encode()).decode()

    def connect(self, cookie: str, state: str, code: str) -> str:
        try:
            expected, verifier, browser = self._cipher("flow").decrypt(cookie.encode(), ttl=FLOW_SECONDS).decode().split(".")
        except (InvalidToken, ValueError):
            raise YouTubeError(RECONNECT, 401) from None
        if not code or not secrets.compare_digest(state.encode(), expected.encode()) or _digest(self.session_id) != browser.encode():
            raise YouTubeError(RECONNECT, 401)
        credentials = self._token(grant_type="authorization_code", code=code,
                                  code_verifier=verifier, redirect_uri=self.redirect)
        if not credentials["refresh"]:
            raise YouTubeError(RECONNECT, 401)
        channel = self._channel(credentials["access"])
        credentials["channel"] = {"id": channel["id"], "title": channel["snippet"]["title"]}
        credentials["handle"] = channel["snippet"].get("customUrl", "")
        credentials["avatar"] = _thumbnail(channel["snippet"])
        existing = next((g.row_id for g in self._grants() if g.channel["id"] == channel["id"]), None)
        return sessions.connect(self.session_id, self._seal(credentials), existing)

    def _grants(self) -> list[_Grant]:
        if not self.configured or not self.session_id:
            return []
        cipher = self._cipher("session")
        grants = []
        for row_id, sealed in sessions.connections(self.session_id):
            try:
                credentials = json.loads(cipher.decrypt(sealed.encode()))
            except InvalidToken:
                sessions.remove(self.session_id, row_id, previous=sealed)
                continue
            grants.append(_Grant(row_id, sealed, credentials))
        return grants

    def _invalidate_current(self) -> None:
        # OAuth callbacks have no current grant. A rejected new account must never
        # revoke another channel, including one refreshed by a concurrent request.
        if self._current:
            sessions.remove(self.session_id, self._current.row_id, previous=self._current.sealed)

    def credentials(self, expected: str) -> dict:
        grants = self._grants()
        if not grants:
            raise YouTubeError(RECONNECT, 401)
        grant = grants[0]
        if (expected or len(grants) > 1) and grant.channel["id"] != expected:
            raise YouTubeError("선택한 채널이 변경되었습니다. 채널을 다시 확인해 주세요.", 409)
        self._current = grant
        creds = grant.credentials
        if creds["expires"] <= time.time():
            try:
                creds.update(self._token(can_edit=creds.get("can_edit", False), grant_type="refresh_token",
                                         refresh_token=creds["refresh"]))
            except YouTubeError as exc:
                if exc.status == 401:
                    self._invalidate_current()
                raise
            sealed = self._seal(creds)
            sessions.refresh(self.session_id, grant.row_id, grant.sealed, sealed)
            grant.sealed = sealed
        return creds

    def status(self) -> dict:
        sessions.purge_expired()
        grants = self._grants()
        # Available even if the selected grant needs refreshing or Google is down.
        channels = [{**g.channel, "handle": g.credentials.get("handle", ""), "avatar": g.credentials.get("avatar", "")}
                    for g in grants]
        return {"configured": self.configured, "channel": grants[0].channel if grants else None, "channels": channels,
                "can_edit": bool(grants and grants[0].credentials.get("can_edit")), "redirect_uri": self.redirect,
                "web_origin": self.origin}

    def _target(self, channel_id: str) -> _Grant:
        grants = self._grants()
        if not channel_id and len(grants) == 1:
            return grants[0]
        for grant in grants:
            if grant.channel["id"] == channel_id:
                return grant
        raise YouTubeError("연결된 채널을 찾지 못했습니다. 채널 목록을 다시 확인해 주세요.", 404)

    def select_channel(self, channel_id: str) -> dict:
        grant = self._target(channel_id)
        if not sessions.activate(self.session_id, grant.row_id):
            raise YouTubeError(RECONNECT, 401)
        return self.status()

    def disconnect(self, channel_id: str) -> tuple[bool, bool]:
        grant = self._target(channel_id)
        if not sessions.remove(self.session_id, grant.row_id):
            raise YouTubeError("이미 연결이 해제되었습니다.", 409)
        try:
            response = self.http.post("https://oauth2.googleapis.com/revoke", data={"token": grant.credentials["refresh"]})
            revoked = response.is_success
        except httpx.HTTPError:
            revoked = False
        return revoked, not sessions.connections(self.session_id)

    def search(self, q: str, order: str, page: str, mine: bool, channel_id: str) -> dict:
        credentials = self.credentials(channel_id)
        query = {"type": "video", "q": q, "order": order, "maxResults": "12"}
        if mine:
            query["channelId"] = credentials["channel"]["id"]
        if page:
            query["pageToken"] = page
        data = self._get("/search", credentials["access"], **query)
        return {"items": _videos(data, True), "next": data.get("nextPageToken", "")}

    def lookup(self, ids: list[str], channel_id: str) -> dict:
        data = self._get("/videos", self.credentials(channel_id)["access"], id=",".join(ids))
        return {"items": _videos(data, False), "next": ""}

    def channel(self, channel_id: str, page: str, q: str) -> dict:
        creds = self.credentials(channel_id)
        channel = self._owner(creds, channel_id, overview=True)
        stats = channel.get("statistics") or {}
        params = {"maxResults": "25"}
        if page:
            params["pageToken"] = page
        if q:
            uploads = self._get("/search", creds["access"], type="video", forMine="true", q=q,
                                fields="items(id/videoId),nextPageToken,prevPageToken", order="date", **params)
            ids = [item.get("id", {}).get("videoId", "") for item in uploads.get("items", [])]
        else:
            playlist = channel.get("contentDetails", {}).get("relatedPlaylists", {}).get("uploads")
            if not playlist:
                raise YouTubeError("채널의 업로드 목록을 확인할 수 없습니다.")
            uploads = self._get("/playlistItems", creds["access"], part="contentDetails", playlistId=playlist, **params)
            ids = [item.get("contentDetails", {}).get("videoId", "") for item in uploads.get("items", [])]
        ids = [vid for vid in ids if VIDEO_ID.fullmatch(vid)]
        videos = {}
        if ids:
            data = self._get("/videos", creds["access"], part="snippet,status,statistics", id=",".join(ids))
            videos = {item["id"]: _owned_video(item, channel_id) for item in data.get("items", [])
                      if item.get("snippet", {}).get("channelId") == channel_id}
        return {
            "id": channel_id, "title": channel["snippet"]["title"], "handle": channel["snippet"].get("customUrl", ""),
            "avatar": _thumbnail(channel["snippet"]),
            "subscribers": None if stats.get("hiddenSubscriberCount") else stats.get("subscriberCount"),
            "views": stats.get("viewCount"), "public_videos": stats.get("videoCount"),
            "items": [videos[vid] for vid in ids if vid in videos],
            "next": uploads.get("nextPageToken", ""), "previous": uploads.get("prevPageToken", ""),
        }

    def edit_video(self, video_id: str, edit: VideoEdit) -> dict:
        creds = self.credentials(edit.channel_id)
        if not creds.get("can_edit"):
            raise YouTubeError("영상 정보 수정 권한이 필요합니다. 계정을 다시 연결해 주세요.", 403)
        self._owner(creds, edit.channel_id)
        data = self._get("/videos", creds["access"], part="snippet,status,statistics", id=video_id)
        item = next((v for v in data.get("items", []) if v.get("id") == video_id), None)
        if not item:
            raise YouTubeError("수정할 영상을 찾을 수 없습니다.", 404)
        changes = _changes(item, edit)
        if changes:
            updated = _json(self._request(
                "PUT", API + "/videos", params={"part": ",".join(changes)},
                headers={"Authorization": f"Bearer {creds['access']}"}, json={"id": video_id, **changes},
            ))
            if updated.get("id") != video_id or not all(updated.get(part) for part in changes):
                raise YouTubeError("저장 결과를 확인할 수 없습니다. 목록을 새로고침해 주세요.")
            item.update(updated)
        return _owned_video(item, edit.channel_id)

    def upload(self, payload: Upload, artifact: ArtifactResponse) -> dict:
        info = artifact.metadata.get("storage") or {}
        mime = info.get("content_type", "").split(";")[0]
        size = info.get("size_bytes")
        if (artifact.type not in {"Video", "FinalVideo"} or not mime.startswith("video/")
                or not size or artifact.metadata.get("source_url")
                or artifact.metadata.get("source") in {"canvas_url_import", "reference_account_ingest"}
                or artifact.metadata.get("allow_direct_asset_use") is False):
            raise YouTubeError("직접 제작하거나 파일로 올린 영상만 업로드할 수 있습니다.", 422)
        credentials = self.credentials(payload.channel_id)
        access = credentials["access"]
        self._owner(credentials, payload.channel_id)
        auth = {"Authorization": f"Bearer {access}"}
        try:
            storage = get_artifact_storage(artifact.uri, artifact.metadata)
            bucket, key = storage_location(artifact.uri, artifact.metadata)
            response = self._request(
                "POST", "https://www.googleapis.com/upload/youtube/v3/videos",
                params={"uploadType": "resumable", "part": "snippet,status", "notifySubscribers": "false"},
                headers={**auth, "X-Upload-Content-Type": mime, "X-Upload-Content-Length": str(size)},
                json={"snippet": {"title": payload.title, "description": payload.description},
                      "status": {"privacyStatus": payload.privacy, "selfDeclaredMadeForKids": payload.made_for_kids,
                                 "containsSyntheticMedia": payload.synthetic}},
            )
            location = response.headers.get("location", "")
            url = urlsplit(location)
            if url.scheme != "https" or url.netloc not in {"www.googleapis.com", "youtube.googleapis.com"}:
                raise YouTubeError("올바른 YouTube 업로드 주소를 받지 못했습니다.")
            response = self._request(
                "PUT", location, headers={**auth, "Content-Type": mime, "Content-Length": str(size)},
                content=storage.iter_bytes(bucket=bucket, key=key), timeout=120,
            )
        except (StorageError, BotoCoreError, OSError):
            raise YouTubeError("저장소에서 영상을 읽지 못했습니다.") from None
        result = _json(response)
        if not VIDEO_ID.fullmatch(str(result.get("id", ""))):
            raise YouTubeError(CHECK_UPLOAD)
        return {"id": result["id"], "privacy": result.get("status", {}).get("privacyStatus")}
