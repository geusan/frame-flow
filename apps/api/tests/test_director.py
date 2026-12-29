import time
from types import SimpleNamespace

import pytest
from test_portrait_edit import upload_video

from app.database import SessionLocal
from app.director import intelligence
from app.director.story import (
    Correction,
    DirectionError,
    Episode,
    Format,
    Replanned,
    Revise,
    Slate,
    revise,
    validate_slate,
)
from app.director.workflows import edit_template
from app.nodes.executors.media_tools import probe_media
from app.service import create_artifact
from app.workflow_authoring import prepare_workflow_draft

LOOK = {
    "zoom": 1,
    "focus_x": 0.5,
    "color": "#FFFFFF",
    "outline": 2,
    "font_size": 50,
    "center_y": 1300,
}


def scene(source=0, role="hook", start=0, end=500, **kw):
    return {
        "source": source,
        "role": role,
        "start_ms": start,
        "end_ms": end,
        "reason": "r",
        "caption": "Test",
        "look": LOOK,
        "rules": [],
    } | kw


def episode(*scenes):
    return {"title": "Sample", "angle": "Hook", "scenes": list(scenes)}


def correction():
    return Correction(
        rule="반전에서 검은 테두리 강조",
        condition="정체 공개",
        role="reveal",
        look=LOOK | {"outline": 8},
        caption=None,
        replaces=[],
    )


def test_bounded_story_and_segment_split():
    original = Episode.model_validate(
        episode(scene(), scene(role="reveal", start=800, end=1500))
    )
    order = Revise(
        request_id="x",
        revision=1,
        run_id="a",
        start_ms=600,
        end_ms=900,
        feedback="검은 테두리",
    )
    edit, _ = revise(original, ["", ""], order, correction())
    assert [s.start_ms for s in edit.scenes] == [0, 800, 900, 1200]
    assert [s.look.outline for s in edit.scenes] == [2, 2, 8, 2]
    assert edit.duration == original.duration == 1200
    for scenes in [
        [scene(1)],
        [scene(end=1600)],
        [scene(), scene()],
        [scene(rules=["other"])],
    ]:
        with pytest.raises(DirectionError):
            validate_slate(
                Slate(episodes=[episode(*scenes)], summary="test"), [1500], 1, []
            )


def test_template_capacity_and_inputs():
    story = Episode.model_validate(
        episode(*[scene(start=i * 200, end=i * 200 + 200) for i in range(11)])
    )
    spec, values = edit_template("Series", story, ["art_material"], [""] * 11)
    with SessionLocal() as db:
        draft = prepare_workflow_draft(db, spec)
        assert not draft.compiled.warnings
    assert "art_material" not in spec.model_dump_json()
    assert values["src1_artifact_id"] == "art_material"
    assert values["cut10_start_ms"] == 2000


def test_correction_across_cuts_preserves_distinct_framing_and_captions():
    original = Episode.model_validate(
        episode(
            scene(),
            scene(start=900, end=1400, look=LOOK | {"zoom": 2}, caption="Second"),
        )
    )
    order = Revise(
        request_id="edit",
        revision=2,
        run_id="a",
        start_ms=300,
        end_ms=900,
        feedback="테두리",
    )
    edited, fonts = revise(original, ["a", "b"], order, correction())
    assert [s.look.outline for s in edited.scenes] == [2, 8, 8, 2]
    assert [s.look.zoom for s in edited.scenes] == [1, 1, 2, 2]
    assert [s.caption for s in edited.scenes] == ["Test", "Test", "Second", "Second"]
    assert fonts == ["a", "a", "b", "b"]


def wait(client, path):
    for _ in range(180):
        job = client.get(path).json()["jobs"][0]
        assert job["state"] == "ready", job["summary"]
        assert all(e["status"] != "FAILED" for e in job["episodes"]), [
            e["error"] for e in job["episodes"]
        ]
        if all(e["status"] == "SUCCEEDED" for e in job["episodes"]):
            return job
        time.sleep(0.15)
    pytest.fail("Timed out waiting for the published execution")


def project(client):
    response = client.post("/projects", json={"name": "Test"})
    assert response.status_code == 201, response.text
    return "/projects/" + response.json()["id"]


def test_production_feedback_and_reuse(client, tmp_path, monkeypatch):
    paths = [tmp_path / "a.mp4", tmp_path / "b.mp4"]
    clips = [upload_video(client, path, i == 0) for i, path in enumerate(paths)]
    with SessionLocal() as db:
        proxy = create_artifact(
            db,
            "ProxyVideo",
            metadata={"reference_id": "ref_test"},
            content=paths[0].read_bytes(),
            content_type="video/mp4",
        )
        db.commit()
    path = project(client)
    calls = []

    def decide(kind, model, context, media, report):
        calls.append(kind)
        if kind == "learn":
            assert media[0][1].id == proxy.id
            return Format(prompt="반전이 있는 릴스"), [1500], "ref"
        if kind == "revise":
            assert media[0][2] == (500, 1000)
            return correction(), [1000], "edit"
        if kind == "replan":
            assert [m[1].id for m in media] == clips
            assert context["episode"]["scenes"][0]["source"] == 0
            assert context["range_ms"] == [500, 1000]
            assert len(context["examples"]) == calls.count("replan") - 1
            assert "검은 테두리" not in context["format"]
            return (
                Replanned(
                    episode=episode(
                        scene(1, "hook", 600, 1300, caption=""), scene(0, "ending")
                    ),
                    summary="다른 단서를 먼저 배치",
                    role="hook",
                    rule="결과를 숨기고 단서로 시작",
                    condition="추리",
                    replaces=[],
                ),
                [1500, 1500],
                "replan",
            )
        assert "반전이 있는 릴스" in context["format"]
        rules = [r["id"] for r in context["examples"]]
        if rules:
            assert "검은 테두리" in context["format"]
        first = episode(
            scene(),
            scene(1, "reveal", rules=rules, look=LOOK),
        )
        return (
            Slate(
                episodes=[first, episode(scene(0, "key_line", 600, 1400))],
                summary="two",
            ),
            [1500, 1500],
            "plan",
        )

    monkeypatch.setattr(intelligence, "decide", decide)
    assert (
        client.post(
            path + "/learn",
            json={"request_id": "a", "revision": 1, "references": ["ref_test"]},
        ).status_code
        == 202
    )
    payload = {"request_id": "b", "revision": 2, "materials": clips}
    response = client.post(path + "/produce", json=payload)
    assert response.status_code == 202, response.text
    assert client.post(path + "/produce", json=payload).json() == response.json()
    assert (
        client.post(path + "/produce", json=payload | {"limit": 1}).status_code == 409
    )
    job = wait(client, path)
    assert len(job["episodes"]) == 2
    e = job["episodes"][0]
    assert e["artifact_id"]
    movie = tmp_path / "final.mp4"
    movie.write_bytes(client.get("/artifacts/" + e["artifact_id"] + "/content").content)
    info = probe_media(movie)
    assert 0.95 <= float(info["format"]["duration"]) < 1.15
    assert info["streams"][1]["codec_type"] == "audio"
    edit = {
        "request_id": "c",
        "revision": 2,
        "run_id": e["run_id"],
        "start_ms": 500,
        "end_ms": 1000,
        "feedback": "검은 테두리",
    }
    other = project(client)
    assert (
        client.post(other + "/revise", json=edit | {"revision": 1}).status_code == 404
    )
    assert client.post(path + "/revise", json=edit).status_code == 202
    fixed = wait(client, path)["episodes"][0]
    assert fixed["artifact_id"] != e["artifact_id"]
    assert fixed["version"] == e["version"]
    result = client.get(path).json()
    rule = result["rules"][0]
    assert rule["source_run"] == e["run_id"] and rule["state"] == "candidate"
    assert result["jobs"][1]["episodes"][0]["plan"]["scenes"][1]["look"]["outline"] == 2
    assert client.get(other).json()["rules"] == []
    assert (
        client.post(
            path + "/produce", json=payload | {"request_id": "stale"}
        ).status_code
        == 409
    )
    assert (
        client.post(
            path + "/produce", json=payload | {"request_id": "d", "revision": 3}
        ).status_code
        == 202
    )
    next_job = wait(client, path)
    assert next_job["episodes"][0]["plan"]["scenes"][1]["rules"] == [rule["id"]]
    assert next_job["episodes"][0]["plan"]["scenes"][1]["look"]["outline"] == 8
    assert len(client.get("/workflows").json()) == 1
    assert calls == ["learn", "produce", "revise", "produce"]
    assert (
        client.patch(
            path + "/rules/" + rule["id"], json={"state": "ignored", "revision": 3}
        ).status_code
        == 200
    )
    assert rule["rule"] not in client.get(path).json()["format_prompt"]
    recut = edit | {
        "request_id": "e",
        "revision": 4,
        "feedback": "결말이 너무 일찍 나왔어",
    }
    assert client.post(path + "/replan", json=recut).status_code == 202
    recut_result = wait(client, path)["episodes"][0]
    assert recut_result["materials"] == clips
    assert recut_result["plan"]["scenes"][0]["source"] == 1
    assert "결과를 숨기고 단서로 시작" in client.get(path).json()["format_prompt"]
    assert (
        client.post(
            path + "/replan",
            json=recut | {"revision": 5, "request_id": "f", "remember": False},
        ).status_code
        == 202
    )
    wait(client, path)
    assert len(client.get(path).json()["rules"]) == 2


def test_bad_material_and_paid_failure(client, tmp_path, monkeypatch):
    path = project(client)
    with SessionLocal() as db:
        source = create_artifact(
            db, "Video", metadata={"reference_id": "ref_private"}, content=b"no"
        )
        db.commit()

    def submit(*ids):
        return client.post(
            path + "/produce",
            json={"request_id": "p", "revision": 1, "materials": list(ids)},
        )

    assert submit(source.id).status_code == 422
    aid = upload_video(client, tmp_path / "clip.mp4", False)
    assert submit(aid, aid).status_code == 422

    def fail(*args):
        raise RuntimeError("private-provider-information")

    monkeypatch.setattr(intelligence, "decide", fail)
    assert submit(aid).status_code == 202
    data = client.get(path).json()
    assert data["jobs"][0]["state"] == "failed" and not data["active_job_id"]
    assert "private-provider-information" not in str(data)


def test_visual_input_and_metered_response(client, tmp_path, monkeypatch):
    from sqlalchemy import select

    from app.database import ArtifactRecord, ProviderCostRecord

    path = project(client)
    aid = upload_video(client, tmp_path / "clip.mp4", False)

    def respond(**kwargs):
        assert kwargs["store"] is False and kwargs["text"]["format"]["strict"]
        assert any(p["type"] == "input_image" for p in kwargs["input"][0]["content"])
        return SimpleNamespace(
            id="req-director",
            output_text='{"episodes":[],"summary":"no story"}',
            usage=None,
        )

    fake = SimpleNamespace(responses=SimpleNamespace(create=respond))
    monkeypatch.setattr(
        intelligence,
        "OpenAIGenerationServices",
        lambda: SimpleNamespace(
            client=SimpleNamespace(with_options=lambda **opts: fake)
        ),
    )
    client.post(
        path + "/produce", json={"request_id": "k", "revision": 1, "materials": [aid]}
    )
    job = wait(client, path)
    assert not job["episodes"] and job["summary"] == "no story"
    with SessionLocal() as db:
        receipt = db.scalar(
            select(ProviderCostRecord).where(ProviderCostRecord.run_id == job["id"])
        )
        assert receipt.provider_request_id == "req-director"
        assert receipt.amount_usd is None
        assert db.get(ArtifactRecord, aid)
