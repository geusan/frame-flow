import asyncio
import base64
import io
import json
import os
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import httpx
import numpy as np
import pytest
from app import canvas_activities
from app import providers_narration as provider
from app.canvas_documents import canonicalize_canvas_document
from app.canvas_runs import create_canvas_run, execute_canvas_node
from app.database import SessionLocal
from app.domain import CanvasRunRequest, ExperimentRunRequest
from app.experiments import request_fingerprint
from app.nodes import node_registry
from app.nodes.contracts import NodeExecutionContext, NodeExecutionResult
from app.nodes.executors import narration
from app.nodes.executors.media_tools import probe_media, video_stream
from app.nodes.executors.portrait import prepare, render
from app.nodes.executors.portrait.motion import track
from app.nodes.executors.portrait.support import PortraitInputError, intervals
from app.nodes.output_ports import artifacts_for_output_port
from PIL import Image
from test_practice_nodes import Store, wav


def context(key, store=None, **kw):
    d = node_registry.get(key, 1)
    return NodeExecutionContext(
        definition=d,
        prompt="아바타",
        request_hash="7" * 64,
        model_alias=d.execution.model_alias,
        experiment_id="ex-portrait",
        artifact_store=store,
        **kw,
    )


def inputs(store, **ports):
    return [
        {"type": store.read(a).type, "target_port": k, "artifact_ids": [a]}
        for k, a in ports.items()
    ]


def execute(key, store, config, **ports):
    result = node_registry.execute(context(key, store), config, inputs(store, **ports))
    assert isinstance(result, NodeExecutionResult)
    return result.output_artifact_ids[0]


def test_voice_request_and_usage_before_decode(monkeypatch):
    events = []

    class Charge:
        def __init__(self, *args):
            events.append(args)

        def submitted(self, rid):
            events.append(rid)

        def complete(self, usage):
            events.append(usage["character_cost"])

    def send(request):
        assert request.url.path.endswith("/5n5gqmaQi9Ewevrz7bOS/with-timestamps")
        assert json.loads(request.content)["model_id"] == provider.MODEL
        return httpx.Response(
            200,
            headers={"request-id": "speech", "character-cost": "3"},
            json={"audio_base64": "??"},
        )

    monkeypatch.setattr(provider, "ProviderCall", Charge)
    service = provider.TimedSpeechService(
        api_key="test", client=httpx.Client(transport=httpx.MockTransport(send))
    )
    with pytest.raises(provider.MediaProviderError) as err:
        service.synthesize(
            voice_id="5n5gqmaQi9Ewevrz7bOS",
            text="아바타",
            language_code="ko",
            voice_settings={},
            seed=1,
        )
    assert not err.value.retryable
    assert events == [
        ("elevenlabs", "text_to_speech", "eleven_multilingual_v2"),
        "speech",
        "3",
    ]
    service.close()


def test_speech_timing_and_provider_checkpoint(monkeypatch):
    store = Store()
    called = []
    raw = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=d=0.4", "-f", "mp3", "-"]
    )

    def transport(req):
        if req.method == "GET":
            return httpx.Response(200, json={})
        body = json.loads(req.content)
        assert body["text"] == "아바타" and body["voice_settings"]["speed"] == 0.9
        assert body["language_code"] == "ko"
        return httpx.Response(
            200,
            headers={"request-id": "voice123"},
            json={
                "audio_base64": base64.b64encode(raw).decode(),
                "alignment": {
                    "characters": list("아바타"),
                    "character_start_times_seconds": [0, 0.1, 0.2],
                    "character_end_times_seconds": [0.1, 0.2, 0.3],
                },
            },
        )

    service = provider.TimedSpeechService(
        api_key="test", client=httpx.Client(transport=httpx.MockTransport(transport))
    )
    monkeypatch.setattr(narration, "TimedSpeechService", lambda: service)
    ctx = context(
        "audio.narrate",
        store,
        provider_tasks=SimpleNamespace(
            claim=lambda *a, **k: called.append(k), remember=lambda *a: called.append(a)
        ),
    )
    r = node_registry.execute(ctx, {}, [{"type": "Prompt", "artifact_ids": ["script"]}])
    assert called == [{"resumable": False}, ("elevenlabs", "narration", "voice123")]
    assert r.output["mimeType"] == "audio/mpeg" and r.provider_request_id.endswith(
        "voice123"
    )
    w = store.writes[-1]
    assert w.metadata["character_times"][1] == ("바", 0.1, 0.2)
    assert w.input_artifact_roles == {"script": "prompt"}


def test_timing_pause_and_contact_are_independent_of_length():
    cfg = node_registry.resolve_config(
        node_registry.get("avatar.motion"), {"listen_segments": "0.5-0.75"}
    )
    matrix = track(np.full(24000, 0.02), [("바", 0, 0.3), ("우", 0.31, 0.46)], cfg)
    assert matrix.shape == (30, 24)
    assert matrix[0, 0] == 0 and matrix[0, 3] > 0
    assert matrix[11, 1] > 0.4 and matrix[3, 0] > 5
    assert matrix[15:22, :4].max() == 0 and matrix[15:22, 5].mean() > 0.4
    assert np.std(matrix[:, 15]) > 0.1
    assert len(track(np.zeros(801), [], cfg)) == 2
    for malformed in ["2-1", "1-3,2-5", "bad"]:
        with pytest.raises(PortraitInputError) as error:
            intervals(malformed)
        assert not error.value.retryable


def test_registry_defaults_port_types_and_fingerprints():
    def fingerprint(key, params):
        d = node_registry.get(key)
        request = ExperimentRunRequest(
            canvas_id="test",
            node_id="test",
            node_key=key,
            parameters=params,
            model_alias=d.execution.model_alias,
            node_contract_version=1,
        )
        return request_fingerprint(
            request, d.execution.model_alias, d.execution.revision
        )

    for key, field, change in [
        ("avatar.motion", "head", 0.23),
        ("audio.narrate", "speed", 0.94),
        ("video.avatar_overlay", "diameter", 310),
        ("video.photo_overlay", "upper_segments", "0.1-0.3"),
    ]:
        d = node_registry.get(key)
        cfg = node_registry.resolve_config(d, {})
        assert (
            fingerprint(key, {})
            == fingerprint(key, cfg)
            != fingerprint(key, {field: change})
        )
        assert d.config_schema["properties"][field]["x-workflow-input"]["enabled"]
    with pytest.raises(ValueError):
        node_registry.resolve_config(node_registry.get("avatar.motion"), {"head": 3})
    with pytest.raises(PortraitInputError):
        execute("avatar.render", Store(), {})
    assert node_registry.get("video.change_voice").contract_version == 1


def test_photo_overlay_rejects_invalid_inputs_and_marks_encoder_failures(monkeypatch):
    from app.nodes.executors.portrait import photo

    store = Store()
    bg = store.add("Video", b"video")
    png = io.BytesIO()
    Image.new("RGB", (320, 320), "red").save(png, format="PNG")
    still = store.add("Image", png.getvalue())
    key = "video.photo_overlay"
    with pytest.raises(ValueError):
        node_registry.resolve_config(node_registry.get(key), {"badge_zoom": 0})
    with pytest.raises(PortraitInputError) as error:
        execute(key, store, {}, background=bg, badge=bg)
    assert not error.value.retryable
    with pytest.raises(PortraitInputError):
        execute(key, store, {"x": 900}, background=bg, badge=still)
    monkeypatch.setattr(
        photo,
        "probe_media",
        lambda _: {"streams": [{"codec_type": "video", "duration": "1"}]},
    )
    with pytest.raises(PortraitInputError):
        execute(key, store, {"upper_segments": "0-2"}, background=bg, badge=still)

    def unavailable(*args, **kwargs):
        raise RuntimeError("encoder unavailable")

    monkeypatch.setattr(photo, "run_media_command", unavailable)
    with pytest.raises(photo.PortraitEngineError) as error:
        execute(key, store, {}, background=bg, badge=still)
    assert error.value.retryable and not store.writes


@pytest.mark.parametrize("temporal", [False, True])
def test_photo_overlay_dispatch_and_switch_frames(
    client, tmp_path, monkeypatch, temporal
):
    monkeypatch.setattr(canvas_activities, "refresh_provider_environment", lambda: None)
    monkeypatch.setattr(canvas_activities.activity, "heartbeat", lambda *_: None)
    path = tmp_path / "plate.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=black:s=180x320:r=30:d=0.3",
            "-f",
            "lavfi",
            "-i",
            "sine=d=0.3",
            "-c:v",
            "libx264",
            str(path),
        ],
        check=True,
    )
    nodes, edges, roles = [], [], {}
    for port, color in [("background", None), ("badge", "red"), ("detail", "blue")]:
        if color:
            buf = io.BytesIO()
            Image.new("RGB", (320, 320), color).save(buf, format="PNG")
            file = (port + ".png", buf.getvalue(), "image/png")
        else:
            file = (path.name, path.read_bytes(), "video/mp4")
        upload = client.post("/artifacts/upload", files={"file": file})
        assert upload.status_code == 201, upload.text
        aid = upload.json()["artifact_id"]
        roles[aid] = port
        nodes.append(
            {
                "id": port,
                "data": {
                    "key": "asset.select",
                    "contractVersion": 2,
                    "outputArtifactIds": [aid],
                    "config": {
                        "artifact_id": aid,
                        "artifact_type": "Image" if color else "Video",
                    },
                },
            }
        )
        edges.append(
            {
                "id": "e-" + port,
                "source": port,
                "sourceHandle": "artifact",
                "target": "photos",
                "targetHandle": port,
            }
        )
    nodes.append(
        {
            "id": "photos",
            "data": {
                "key": "video.photo_overlay",
                "contractVersion": 1,
                "config": {"upper_segments": "0.1-0.2", "layout": "뉴스 프레임"},
            },
        }
    )
    saved = client.post(
        "/canvases",
        json={
            "name": "Still photos",
            "document": canonicalize_canvas_document(nodes, edges),
        },
    ).json()
    request = CanvasRunRequest(
        canvas_id=saved["id"],
        canvas_revision=saved["revision"],
        target_node_id="photos",
    )
    with SessionLocal() as db:
        run_id = create_canvas_run(db, request).id
    if temporal:
        result = asyncio.run(
            canvas_activities.execute_canvas_node_activity(run_id, "photos")
        )
    else:
        result = execute_canvas_node(run_id, "photos")
    ref = result["artifact_ids"][0]
    artifact = client.get(f"/artifacts/{ref}").json()
    meta = artifact["metadata"]
    assert artifact["schema_id"] == "video.photo_overlay.v1"
    assert meta["input_artifact_roles"] == roles
    assert (
        meta["definition_digest"]
        == node_registry.get("video.photo_overlay").definition_digest
    )
    assert meta["normalized_config"]["diameter"] == 396
    assert meta["renderer_revision"].startswith("video-photo-overlay.v1+ffmpeg:")
    assert execute_canvas_node(run_id, "photos")["artifact_ids"] == [ref]
    output = tmp_path / "output.mp4"
    output.write_bytes(client.get(f"/artifacts/{ref}/content").content)
    assert len(probe_media(output)["streams"]) == 1
    raw = subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            str(output),
            "-vf",
            "scale=270:480",
            "-pix_fmt",
            "rgb24",
            "-f",
            "rawvideo",
            "-",
        ]
    )
    frames = np.frombuffer(raw, np.uint8).reshape(9, 480, 270, 3)
    detail = [False] * 3 + [True] * 3 + [False] * 3
    assert (frames[:, 200, 135, 2] > 200).tolist() == detail
    assert (frames[:, 408, 59, 0] < 50).tolist() == detail
    assert frames[:, 120, 23].max() < 30  # Top credit.
    assert frames[:, 448, 59].max() < 30  # Badge label.


@pytest.mark.parametrize("temporal", [False, True])
def test_speech_motion_dispatch_and_lineage(client, monkeypatch, temporal):
    monkeypatch.setattr(canvas_activities, "refresh_provider_environment", lambda: None)
    monkeypatch.setattr(canvas_activities.activity, "heartbeat", lambda *_: None)
    uploaded = client.post(
        "/artifacts/upload", files={"file": ("voice.wav", wav(0.2), "audio/wav")}
    )
    assert uploaded.status_code == 201, uploaded.text
    audio_id = uploaded.json()["artifact_id"]
    nodes = [
        {
            "id": "voice",
            "data": {
                "key": "asset.select",
                "contractVersion": 2,
                "config": {"artifact_id": audio_id, "artifact_type": "Audio"},
                "outputArtifactIds": [audio_id],
            },
        },
        {"id": "motion", "data": {"key": "avatar.motion", "contractVersion": 1}},
    ]
    edge = {
        "id": "e",
        "source": "voice",
        "sourceHandle": "artifact",
        "target": "motion",
        "targetHandle": "audio",
    }
    document = canonicalize_canvas_document(nodes, [edge])
    saved = client.post(
        "/canvases", json={"name": "Speech motion", "document": document}
    ).json()
    request = CanvasRunRequest(
        canvas_id=saved["id"],
        canvas_revision=saved["revision"],
        target_node_id="motion",
    )
    with SessionLocal() as db:
        run_id = create_canvas_run(db, request).id
    if temporal:
        result = asyncio.run(
            canvas_activities.execute_canvas_node_activity(run_id, "motion")
        )
    else:
        result = execute_canvas_node(run_id, "motion")
    artifact = client.get(f"/artifacts/{result['artifact_ids'][0]}").json()
    assert artifact["schema_id"] == "data.avatar_performance.v1"
    assert artifact["metadata"]["frame_count"] == 6
    assert artifact["metadata"]["input_artifact_roles"] == {audio_id: "audio"}
    assert (
        artifact["metadata"]["definition_digest"]
        == node_registry.get("avatar.motion", 1).definition_digest
    )
    assert (
        execute_canvas_node(run_id, "motion")["artifact_ids"] == result["artifact_ids"]
    )


def test_native_portrait_through_overlay(tmp_path, monkeypatch):
    pytest.importorskip("cv2")
    if not shutil.which("c++"):
        pytest.skip("Install a C++17 compiler to run the render integration test")
    native = Path(render.__file__).with_name("native")
    subprocess.run(
        [
            "c++",
            "-std=c++17",
            "-O2",
            str(native / "render.cpp"),
            "-o",
            str(tmp_path / "ff-portrait"),
        ],
        check=True,
    )
    monkeypatch.setenv("PATH", str(tmp_path) + os.pathsep + os.environ["PATH"])
    monkeypatch.setattr(
        prepare.PreparePortrait, "runtime_revision", staticmethod(lambda d, c: "test")
    )
    lm = np.zeros((478, 3), dtype="float32")
    lm[[33, 263, 13], :2] = [[411, 265], [604, 232], [515, 424]]
    monkeypatch.setattr(
        prepare, "detect", lambda im: (lm, np.full((750, 1080), 1, dtype="float32"))
    )
    store = Store()
    buf = io.BytesIO()
    Image.new("RGB", (1080, 750), (95, 53, 43)).save(buf, format="PNG")
    portrait = store.add("Image", buf.getvalue())
    mouth = store.add("Image", buf.getvalue())
    r = node_registry.execute(
        context("avatar.prepare", store),
        {},
        inputs(store, portrait=portrait, mouth=mouth),
    )
    refs = [store.read(ref) for ref in r.output_artifact_ids]
    port = node_registry.get("avatar.prepare").ports.outputs[0]
    assert artifacts_for_output_port(
        node_registry.get("avatar.prepare"), port, refs
    ) == [refs[0].id]
    assert store.writes[0].input_artifact_roles == {
        portrait: "portrait",
        mouth: "mouth",
    }
    voice = store.add(
        "Audio",
        subprocess.check_output(
            [
                "ffmpeg",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "sine=d=0.2",
                "-f",
                "wav",
                "-",
            ]
        ),
    )
    motion = execute("avatar.motion", store, {}, audio=voice)
    clip = execute("avatar.render", store, {}, rig=refs[0].id, motion=motion)
    bg = store.add("Video", store.read(clip).data)
    final = execute(
        "video.avatar_overlay",
        store,
        {"layout": "뉴스 프레임", "upper_segments": "0.1-0.2"},
        avatar=clip,
        background=bg,
    )
    file = tmp_path / "result.mp4"
    file.write_bytes(store.read(final).data)
    result = probe_media(file)
    assert len(result["streams"]) == 1
    assert (
        video_stream(result)["width"] == 1080
        and video_stream(result)["nb_frames"] == "6"
    )
    assert store.writes[-1].input_artifact_roles == {bg: "background", clip: "avatar"}
