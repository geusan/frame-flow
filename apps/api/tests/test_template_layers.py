import asyncio
import io
import subprocess

import pytest
from PIL import Image

from app import canvas_activities
from app.canvas_documents import canonicalize_canvas_document
from app.canvas_runs import create_canvas_run, execute_canvas_node
from app.database import SessionLocal
from app.domain import CanvasRunRequest, ExperimentRunRequest
from app.experiments import request_fingerprint
from app.nodes import node_registry
from app.nodes.contracts import NodeExecutionResult
from app.nodes.executors import template_layers as layers
from app.nodes.executors.media_tools import probe_media
from app.nodes.port_types import port_type_registry
from test_practice_nodes import Store, config, ctx, inp

REGION = "image.text_region"
PLACEMENT = "image.place_region"
OVERLAY = "video.overlay_layers"
EXAMPLE = {"heading": "Support", "prefix": "Bank", "content": "001-002-003"}


def render(store, **overrides):
    result = node_registry.execute(ctx(REGION, store), EXAMPLE | overrides, [])
    assert isinstance(result, NodeExecutionResult)
    assert result.cost_usd == 0 and result.output["kind"] == "image"
    return store.read(result.output_artifact_ids[0])


def test_text_region_contract_and_bounds():
    region = node_registry.get(REGION)
    overlay = node_registry.get(OVERLAY)
    assert region.editor.kind == overlay.editor.kind == "generic"
    assert overlay.ports.inputs[1].multiple and overlay.ports.inputs[1].required
    assert port_type_registry.compatible(region.ports.outputs[0].type, overlay.ports.inputs[1].type)
    assert not port_type_registry.compatible(region.ports.outputs[0].type, overlay.ports.inputs[0].type)
    assert not region.config_schema["properties"]["font_artifact_id"].get("x-workflow-input")
    assert config(REGION)["content"] == ""
    for invalid in (
        {"content": 123},
        {"visible": "true"},
        {"color": "red"},
        {"font_size": 301},
        {"content": "a\nb"},
        {"width": 0},
        {"foo": 1},
    ):
        with pytest.raises(ValueError):
            config(REGION, **invalid)
    store = Store()
    asset = render(store, width=440, height=60)
    write = store.writes[-1]
    assert asset.schema_id == "image.text_region.v1"
    assert write.metadata["normalized_config"]["content"] == EXAMPLE["content"]
    assert 16 <= write.metadata["rendered_font_size"] < 50
    image = Image.open(io.BytesIO(asset.data))
    assert image.size == (1080, 1920) and image.mode == "RGBA"
    x0, y0, x1, y1 = image.getbbox()
    assert 320 <= x0 < x1 <= 760 and 1323 <= y0 < y1 <= 1383
    hidden = render(store, visible=False)
    assert Image.open(io.BytesIO(hidden.data)).getbbox() is None
    for invalid in ({"center_y": 0}, {"content": " "}, {"width": 16}):
        with pytest.raises(layers.LayerInputError) as error:
            render(store, **invalid)
        assert not error.value.retryable
    assert len(store.writes) == 2


def test_font_lineage_and_stack_order():
    store = Store()
    font_bytes, index, _ = layers._system_font()
    with layers.TTFont(io.BytesIO(font_bytes), fontNumber=index) as font:
        buf = io.BytesIO()
        font.save(buf)
    face_id = store.add("Font", buf.getvalue(), "font.face.v1")
    first = render(store, font_artifact_id=face_id, color="#FF0000")
    assert store.writes[-1].input_artifact_roles == {face_id: "font"}
    assert store.writes[-1].metadata["font_sha256"] == store.read(face_id).sha256
    second = render(store, font_artifact_id=face_id, color="#0000FF")
    ids = [first.id, second.id]
    assert layers._stack(store, ids).tobytes() != layers._stack(store, ids[::-1]).tobytes()
    with pytest.raises(layers.LayerInputError):
        render(store, font_artifact_id=first.id)
    with pytest.raises(layers.LayerInputError):
        layers._stack(store, [store.add("Image", b"bad")])


def portrait_png():
    buffer = io.BytesIO()
    image = Image.new("RGBA", (480, 450), (180, 60, 30, 128))
    image.paste((0, 0, 0, 0), (0, 0, 50, 50))
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def test_place_region_preserves_scale_transparency_and_center():
    d = node_registry.get(PLACEMENT)
    assert d.editor.kind == "generic"
    assert d.ports.inputs[0].required and not d.ports.inputs[0].multiple
    assert d.ports.outputs[0].type == node_registry.get(OVERLAY).ports.inputs[1].type
    assert config(PLACEMENT) == {"visible": True, "center_x": 540, "center_y": 960, "scale_percent": 100}
    for patch in ({"scale_percent": 0}, {"scale_percent": 401}, {"visible": 0}, {"center_y": 1.5}):
        with pytest.raises(ValueError):
            config(PLACEMENT, **patch)
    store = Store()
    source = store.add("Image", portrait_png())
    inputs = [inp("Image", source, "graphic")]
    params = dict(center_x=144, center_y=1750, scale_percent=60)
    output = node_registry.execute(ctx(PLACEMENT, store), params, inputs)
    assert isinstance(output, NodeExecutionResult) and output.cost_usd == 0.0
    assert output.metadata["bounds"] == [0, 1615, 288, 270]
    assert output.metadata["original_size"] == [480, 450]
    assert output.metadata["normalized_config"] == params | {"visible": True}
    assert output.metadata["schema_id"] == "image.place_region.v1"
    assert output.metadata["definition_digest"] == d.definition_digest
    assert output.metadata["lineage_roles"] == {source: "graphic"}
    assert len(output.metadata["renderer_revision"]) <= 64
    result = Image.open(io.BytesIO(store.writes[-1].content))
    assert result.size == (1080, 1920) and result.getbbox() == (0, 1615, 288, 1885)
    assert result.getpixel((1, 1616))[3] == 0
    assert result.getpixel((144, 1750))[3] == 128
    node_registry.execute(ctx(PLACEMENT, store), params | {"visible": False}, inputs)
    assert Image.open(io.BytesIO(store.writes[-1].content)).getbbox() is None
    for bad in (
        [],
        inputs * 2,
        [inp("Image", source, "unknown")],
        [inp("Video", store.add("Video", portrait_png()), "graphic")],
        [inp("Image", store.add("Image", b"bad"), "graphic")],
    ):
        with pytest.raises(layers.LayerInputError) as exc:
            node_registry.execute(ctx(PLACEMENT, store), params, bad)
        assert exc.value.retryable is False
    with pytest.raises(layers.LayerInputError):
        node_registry.execute(ctx(PLACEMENT, store), params | {"center_x": 143}, inputs)
    assert len(store.writes) == 2


def test_hash_and_error_policy(monkeypatch):
    def fingerprint(key, parameters, inputs):
        definition = node_registry.get(key)
        request = ExperimentRunRequest(
            canvas_id="draft",
            node_id="n",
            node_key=key,
            node_contract_version=1,
            prompt="",
            model_alias=definition.execution.model_alias,
            parameters=parameters,
            inputs=inputs,
        )
        return request_fingerprint(request, request.model_alias, definition.execution.revision)

    initial = fingerprint(REGION, EXAMPLE, [])
    assert initial == fingerprint(REGION, config(REGION, **EXAMPLE), [])
    for change in ({"visible": False}, {"center_y": 1320}, {"prefix": "Other"}, {"content": "001"}):
        assert initial != fingerprint(REGION, EXAMPLE | change, [])
    inputs = [inp("Image", name, "layers") for name in ("top", "bottom")]
    assert fingerprint(OVERLAY, {}, inputs) != fingerprint(OVERLAY, {}, inputs[::-1])
    graphic = [inp("Image", "badge", "graphic")]
    assert fingerprint(PLACEMENT, {}, graphic) == fingerprint(PLACEMENT, config(PLACEMENT), graphic)
    assert fingerprint(PLACEMENT, {}, graphic) != fingerprint(PLACEMENT, {"scale_percent": 60}, graphic)
    store = Store()
    with pytest.raises(layers.LayerInputError):
        node_registry.execute(ctx(OVERLAY, store), {}, inputs)
    source = store.add("Video", b"source")
    photo = render(store)
    monkeypatch.setattr(
        layers,
        "probe_media",
        lambda _: {"streams": [{"codec_type": "video", "width": 1080, "height": 1920}]},
    )

    def fail(*args, **kwargs):
        raise RuntimeError("encoder down")

    monkeypatch.setattr(layers, "run_media_command", fail)
    with pytest.raises(layers.LayerRenderError) as error:
        node_registry.execute(
            ctx(OVERLAY, store),
            {},
            [inp("Video", source, "background"), inp("Image", photo.id, "layers")],
        )
    assert error.value.retryable and len(store.writes) == 1


@pytest.mark.parametrize("temporal", [False, True])
def test_regions_dispatch_and_publish(client, tmp_path, monkeypatch, temporal):
    monkeypatch.setattr(canvas_activities, "refresh_provider_environment", lambda: None)
    monkeypatch.setattr(canvas_activities.activity, "heartbeat", lambda *_: None)
    plate = tmp_path / "plate.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=black:s=1080x1920:r=30:d=0.2",
            "-f",
            "lavfi",
            "-i",
            "sine=d=0.2",
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            str(plate),
        ],
        check=True,
    )
    aid = client.post(
        "/artifacts/upload", files={"file": ("plate.mp4", plate.read_bytes(), "video/mp4")}
    ).json()["artifact_id"]
    photo = client.post(
        "/artifacts/upload", files={"file": ("badge.png", portrait_png(), "image/png")}
    ).json()["artifact_id"]

    def node(key, kind, cfg, **data):
        return {"id": key, "data": {"key": kind, "contractVersion": 1, "config": cfg, **data}}

    nodes = [
        node(
            "plate",
            "asset.select",
            {"artifact_id": aid, "artifact_type": "Video"},
            contractVersion=2,
            outputArtifactIds=[aid],
        ),
        node("headline", REGION, {"content": "Title", "center_y": 202}),
        node("support", REGION, EXAMPLE),
        node(
            "portrait",
            "asset.select",
            {"artifact_id": photo, "artifact_type": "Image"},
            contractVersion=2,
            outputArtifactIds=[photo],
        ),
        node("avatar", PLACEMENT, {"center_x": 144, "center_y": 1750, "scale_percent": 60}),
        node("unconnected", REGION, {"content": "Unused"}),
        node("compose", OVERLAY, {}),
    ]
    edges = [
        {
            "id": "e-" + key,
            "source": key,
            "target": "compose",
            "sourceHandle": "artifact" if key == "plate" else "layer",
            "targetHandle": "background" if key == "plate" else "layers",
        }
        for key in ("plate", "support", "headline", "avatar")
    ]
    edges.append(
        dict(
            id="e-portrait",
            source="portrait",
            target="avatar",
            sourceHandle="artifact",
            targetHandle="graphic",
        )
    )
    wf = client.post("/workflows", json={"name": "Regions"}).json()
    saved = client.put(
        "/canvases/" + wf["draft_canvas_id"],
        json={
            "name": "Regions",
            "expected_revision": 1,
            "document": canonicalize_canvas_document(nodes, edges),
            "draft_contract": {
                "schema_version": "workflow.contract.draft.v1",
                "inputs": [
                    {"key": "number", "type": "string", "label": "Number", "required": True},
                    {
                        "key": "avatar_scale",
                        "type": "integer",
                        "label": "Scale",
                        "required": False,
                        "default": 60,
                    },
                ],
                "bindings": [
                    {
                        "target": {"node_id": "support", "path": "/config/content"},
                        "value": {"kind": "input", "key": "number"},
                    },
                    {
                        "target": {"node_id": "avatar", "path": "/config/scale_percent"},
                        "value": {"kind": "input", "key": "avatar_scale"},
                    },
                ],
                "outputs": [
                    {
                        "key": "finished",
                        "node_id": "compose",
                        "label": "Video",
                        "primary": True,
                        "port_key": "video",
                        "port_type": "media.video.v1",
                    }
                ],
            },
        },
    )
    assert saved.status_code == 200, saved.text
    canvas = saved.json()
    version = client.post(
        f"/workflows/{wf['id']}/publish", json={"expected_canvas_revision": canvas["revision"]}
    )
    assert version.status_code == 201, version.text
    frozen = version.json()["graph"]
    assert {n["id"] for n in frozen["nodes"]} == {
        "plate",
        "support",
        "headline",
        "compose",
        "portrait",
        "avatar",
    }
    assert next(n for n in frozen["nodes"] if n["id"] == "avatar")["config"]["scale_percent"] == 60
    assert next(n for n in frozen["nodes"] if n["id"] == "support")["config"]["center_y"] == 1353
    with SessionLocal() as db:
        run_id = create_canvas_run(
            db,
            CanvasRunRequest(canvas_id=canvas["id"], canvas_revision=canvas["revision"]),
        ).id

    def run(key):
        if temporal:
            return asyncio.run(canvas_activities.execute_canvas_node_activity(run_id, key))
        return execute_canvas_node(run_id, key)

    ids = [run(key)["artifact_ids"][0] for key in ("support", "headline", "avatar")]
    badge = client.get(f"/artifacts/{ids[-1]}").json()
    assert badge["metadata"]["input_artifact_roles"] == {photo: "graphic"}
    assert badge["metadata"]["bounds"] == [0, 1615, 288, 270]
    result = run("compose")
    ref = result["artifact_ids"][0]
    assert run("compose")["artifact_ids"] == [ref]
    artifact = client.get(f"/artifacts/{ref}").json()
    meta = artifact["metadata"]
    assert artifact["schema_id"] == "video.overlay_layers.v1"
    assert meta["input_artifact_roles"] == {aid: "background", **dict.fromkeys(ids, "layer")}
    assert meta["layer_ids"] == ids
    assert meta["definition_digest"] == node_registry.get(OVERLAY).definition_digest
    assert meta["renderer_revision"].startswith("overlay-layers.v1+ffmpeg:")
    assert len(meta["renderer_revision"]) <= 64
    movie = tmp_path / "render.mp4"
    movie.write_bytes(client.get(f"/artifacts/{ref}/content").content)
    streams = probe_media(movie)["streams"]
    assert streams[0]["nb_frames"] == "6" and streams[1]["codec_type"] == "audio"

    def audio(file):
        return subprocess.check_output(
            ["ffmpeg", "-v", "error", "-i", str(file), "-map", "0:a", "-c", "copy", "-f", "hash", "-"]
        )

    assert audio(movie) == audio(plate)
    pixels = subprocess.check_output(
        [
            "ffmpeg",
            "-v",
            "error",
            "-i",
            str(movie),
            "-vf",
            "crop=960:64:60:1320,format=gray",
            "-f",
            "rawvideo",
            "-",
        ]
    )
    assert all(max(pixels[i : i + 960 * 64]) > 175 for i in range(0, len(pixels), 960 * 64))
