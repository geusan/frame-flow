"""User-initiated publishing. No uploads are scheduled by Canvas or Workflow runs."""
from collections.abc import Iterator
from typing import Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse

from ...contexts.artifacts.application import ArtifactApplication
from ...contexts.artifacts.domain import ArtifactNotFoundError
from ...infrastructure.persistence.youtube_sessions import SESSION_LIFETIME
from ...youtube import FLOW_SECONDS, VIDEO_ID, Upload, VideoEdit, YouTube, YouTubeError
from ..dependencies import get_artifact_application

router = APIRouter(prefix="/youtube", tags=["youtube"])
SESSION = "frameflow_yt"
FLOW = "frameflow_yt_flow"


def youtube(request: Request, response: Response) -> Iterator[YouTube]:
    response.headers["Cache-Control"] = "no-store"
    with httpx.Client(timeout=20) as http:
        service = YouTube(http, request.cookies.get(SESSION, ""))
        if request.url.path != "/youtube/callback" and request.headers.get("origin") != service.origin:
            raise HTTPException(403, f"YouTube 메뉴를 {service.origin} 에서 열어 주세요.")
        try:
            yield service
        except YouTubeError as exc:
            raise HTTPException(exc.status, str(exc)) from exc


@router.get("/status")
def status(service: YouTube = Depends(youtube)):
    return service.status()


@router.post("/connect")
def authorize(response: Response, service: YouTube = Depends(youtube)):
    url, cookie = service.authorize()
    response.set_cookie(FLOW, cookie, httponly=True, secure=service.redirect.startswith("https://"),
                        path="/youtube/callback", samesite="lax", max_age=FLOW_SECONDS)
    return {"url": url}


@router.get("/callback")
def callback(request: Request, code: str = "", state: str = "", error: str = "", service: YouTube = Depends(youtube)):
    # FastAPI has parsed the parameters. Keep one-time codes out of Uvicorn's access log.
    request.scope["query_string"] = b""
    session_id = ""
    try:
        session_id = service.connect(request.cookies.get(FLOW, ""), state, code if not error else "")
        result = "connected"
    except YouTubeError as exc:
        result = "denied" if error == "access_denied" else {
            404: "no-channel", 403: "permissions", 401: "expired",
        }.get(exc.status, "failed")
    response = RedirectResponse(f"{service.origin}/settings?youtube={result}#youtube-accounts", status_code=303,
                                headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})
    response.delete_cookie(FLOW, path="/youtube/callback")
    if session_id:
        response.set_cookie(SESSION, session_id, httponly=True, secure=service.redirect.startswith("https://"),
                            samesite="lax", path="/youtube", max_age=int(SESSION_LIFETIME.total_seconds()))
    return response


@router.post("/connection/select")
def select_channel(channel_id: str = Query(min_length=1, max_length=128), service: YouTube = Depends(youtube)):
    return service.select_channel(channel_id)


@router.delete("/connection")
def disconnect(response: Response, channel_id: str = Query(default="", max_length=128),
               service: YouTube = Depends(youtube)):
    revoked, empty = service.disconnect(channel_id)
    if empty:
        response.delete_cookie(SESSION, path="/youtube")
    return {"revoked": revoked}


@router.get("/channel")
def channel(channel_id: str = Query(min_length=1, max_length=128), page: str = Query(default="", max_length=512),
            q: str = Query(default="", max_length=200),
            service: YouTube = Depends(youtube)):
    return service.channel(channel_id, page, q.strip())


@router.put("/videos/{video_id}")
def edit_video(video_id: str, payload: VideoEdit, service: YouTube = Depends(youtube)):
    if not VIDEO_ID.fullmatch(video_id):
        raise HTTPException(422, "올바른 YouTube 영상 ID가 필요합니다.")
    return service.edit_video(video_id, payload)


@router.get("/search")
def search(q: str = Query(min_length=1, max_length=200), order: Literal["relevance", "date", "viewCount"] = "relevance",
           mine: bool = False, channel_id: str = Query(default="", max_length=128),
           page: str = Query(default="", max_length=512), service: YouTube = Depends(youtube)):
    if not q.strip():
        raise HTTPException(422, "검색어를 입력해 주세요.")
    return service.search(q.strip(), order, page, mine, channel_id)


@router.get("/videos")
def videos(ids: str = Query(max_length=600), channel_id: str = Query(default="", max_length=128),
           service: YouTube = Depends(youtube)):
    values = ids.split(",")
    if len(values) > 50 or not all(VIDEO_ID.fullmatch(value) for value in values):
        raise HTTPException(422, "올바른 YouTube 영상 ID가 필요합니다.")
    return service.lookup(values, channel_id)


@router.post("/uploads", status_code=201)
def upload(payload: Upload, service: YouTube = Depends(youtube),
           artifacts: ArtifactApplication = Depends(get_artifact_application)):
    try:
        artifact = artifacts.get_artifact(payload.artifact_id)
    except ArtifactNotFoundError:
        raise HTTPException(404, "영상을 찾을 수 없습니다.") from None
    return service.upload(payload, artifact)
