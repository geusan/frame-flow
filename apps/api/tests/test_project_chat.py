from test_director import episode, scene, wait
from test_portrait_edit import upload_video

from app.director import intelligence
from app.director.chat import ChatProduction, Reply


def test_conversation_creates_one_session_and_reuses_context(
    client, monkeypatch, tmp_path
):
    url = "https://www.youtube.com/watch?v=abcdefghijk"
    initial = {
        "request_id": "one",
        "revision": 1,
        "text": f"미스터리 쇼츠 {url} 처럼 만들어 줘",
        "links": [{"url": url, "role": "reference"}],
    }
    calls = []

    def decide(kind, model, context, media, report):
        calls.append(kind)
        if len(calls) == 1:
            assert media[0][0] == "reference"
            assert url not in context["message"]
            assert context["conversation"] == []
            return (
                Reply(
                    title="미스터리",
                    prompt="단서 제시",
                    reply="어떤 단서를 먼저 보여줄까요?",
                ),
                [3000],
                "one",
            )
        assert context["conversation"][0]["assistant"] == "어떤 단서를 먼저 보여줄까요?"
        if len(calls) == 2:
            assert context["format"] == "단서 제시"
            assert not media
            return (
                Reply(title="무시", prompt="열쇠 강조", reply="열쇠부터 보여줄게요."),
                [],
                "two",
            )
        assert context["format"] == "열쇠 강조"
        assert media[0][0] == "material"
        return (
            ChatProduction(
                title="제목",
                prompt="열쇠 강조",
                reply="제작 중",
                episodes=[episode(scene())],
            ),
            [1500],
            "three",
        )

    monkeypatch.setattr(intelligence, "decide", decide)
    first = client.post("/projects/chat", json=initial)
    assert first.status_code == 202, first.text
    key = first.json()["project_id"]
    path = "/projects/" + key
    wait(client, path)
    assert client.post("/projects/chat", json=initial).json() == first.json()
    assert (
        client.post("/projects/chat", json=initial | {"text": url}).status_code == 409
    )
    assert len(client.get("/projects").json()) == 1
    project = client.get(path).json()
    assert project["name"] == "미스터리" and project["revision"] == 2
    assert len(project["references"]) == 1
    assert project["jobs"][0]["order"]["text"] == initial["text"]
    followup = {
        "request_id": "two",
        "revision": 2,
        "project_id": key,
        "text": "열쇠를 강조해줘",
    }
    assert client.post("/projects/chat", json=followup).status_code == 202
    wait(client, path)
    assert (
        client.post(
            "/projects/chat", json=followup | {"request_id": "stale"}
        ).status_code
        == 409
    )
    clip = upload_video(client, tmp_path / "clip.mp4", False)
    assert (
        client.post(
            "/projects/chat",
            json=followup
            | {"text": "", "request_id": "three", "revision": 3, "materials": [clip]},
        ).status_code
        == 202
    )
    rendered = wait(client, path)
    assert rendered["episodes"][0]["materials"] == [clip]
    assert rendered["episodes"][0]["artifact_id"]
    assert calls == ["chat", "chat", "chat_produce"]
    project = client.get(path).json()
    assert project["name"] == "미스터리" and project["prompt"] == "열쇠 강조"
    assert len(project["jobs"]) == 3


def test_chat_failure_and_validation(client, monkeypatch):
    initial = {"request_id": "one", "revision": 1, "text": " "}
    for payload in [
        initial,
        initial
        | {
            "text": "test",
            "links": [{"url": "https://example.org/", "role": "reference"}],
        },
        initial | {"materials": ["nonexistent"]},
    ]:
        assert client.post("/projects/chat", json=payload).status_code == 422
    assert client.get("/projects").json() == []

    def fail(*args):
        raise RuntimeError("private provider information")

    monkeypatch.setattr(intelligence, "decide", fail)
    response = client.post("/projects/chat", json=initial | {"text": "새 주제"})
    project = client.get("/projects/" + response.json()["project_id"]).json()
    assert not project["active_job_id"]
    assert project["jobs"][0]["state"] == "failed"
    assert project["jobs"][0]["order"]["text"] == "새 주제"
    assert "private provider information" not in str(project)


def test_mixed_chat_cannot_cut_a_reference(client, tmp_path, monkeypatch):
    url = "https://www.youtube.com/watch?v=abcdefghijk"

    def decide(kind, model, context, media, report):
        assert [m[0] for m in media] == ["material", "reference"]
        return (
            ChatProduction(
                title="제목",
                prompt="후킹",
                reply="임시",
                episodes=[episode(scene(source=1))],
            ),
            [1500, 3000],
            "bad",
        )

    monkeypatch.setattr(intelligence, "decide", decide)
    clip = upload_video(client, tmp_path / "clip.mp4", False)
    response = client.post(
        "/projects/chat",
        json={
            "request_id": "mixed",
            "revision": 1,
            "text": url,
            "links": [{"url": url, "role": "reference"}],
            "materials": [clip],
        },
    )
    project = client.get("/projects/" + response.json()["project_id"]).json()
    assert "원본 범위" in project["jobs"][0]["summary"]
    assert not project["prompt"] and not project["workflow_id"]
