"""Static text and image layers and ordered alpha composition for portrait templates."""

from __future__ import annotations

import hashlib
import io
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

from fontTools.ttLib import TTFont, TTLibError
from PIL import Image, ImageDraw, ImageFont, ImageOps, features

from ..contracts import NodeArtifactWrite, NodeExecutionContext, NodeExecutionResult
from ..port_types import port_type_registry
from .frame_extract import _renderer_revision
from .media_tools import probe_media, run_media_command, video_stream, write_media_artifact

SIZE = (1080, 1920)
RASTER = f"pillow:{Image.__version__}+freetype:{features.version('freetype2')}"


class LayerInputError(ValueError):
    retryable = False


class LayerRenderError(RuntimeError):
    retryable = True


def _save(ctx: NodeExecutionContext, config, revision, roles, data, mime, name, title, **extra):
    definition = ctx.definition
    contract = definition.artifact_contract
    store = ctx.require_artifact_store()
    metadata = {
        "source": "node_executor_registry",
        "immutable": True,
        "provider": "local",
        "experiment_id": ctx.experiment_id,
        "request_hash": ctx.request_hash,
        "definition_digest": definition.definition_digest,
        "model_alias": ctx.model_alias,
        "normalized_config": config,
        "executor_revision": definition.execution.revision,
        "execution_mode": revision,
        "renderer_revision": revision,
        "rasterizer": RASTER,
        "output_role": contract.output_role,
        "width": SIZE[0],
        "height": SIZE[1],
        **extra,
    }
    artifact = store.create(
        NodeArtifactWrite(
            artifact_type=contract.primary_type,
            schema_id=contract.schema_id,
            input_artifact_ids=list(roles),
            input_artifact_roles=roles,
            metadata=metadata,
            content=data,
            content_type=mime,
            filename=name,
        )
    )
    store.flush()
    return NodeExecutionResult(
        output={
            "kind": mime.split("/")[0],
            "title": title,
            "url": store.content_url(artifact.id),
            "mimeType": mime,
        },
        output_artifact_ids=[artifact.id],
        provider_request_id="local_" + ctx.request_hash[:20],
        cost_usd=0.0,
        metadata=dict(
            metadata,
            artifact_type=contract.primary_type,
            schema_id=contract.schema_id,
            input_artifact_ids=list(roles),
            lineage_roles=roles,
            retryable=False,
        ),
    )


@lru_cache(maxsize=1)
def _system_font():
    for name, index in (
        ("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc", 1),
        ("/System/Library/Fonts/AppleSDGothicNeo.ttc", 1),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 0),
    ):
        if Path(name).is_file():
            data = Path(name).read_bytes()
            return data, index, hashlib.sha256(data).hexdigest()
    raise LayerRenderError("시스템 글꼴이 없습니다. 등록된 한글 글꼴을 지정하세요.")


def _font_source(ctx, cfg):
    key = cfg["font_artifact_id"]
    if not key:
        return _system_font()
    font = ctx.require_artifact_store().read(key)
    if font.type != "Font" or font.schema_id != "font.face.v1":
        raise LayerInputError("등록된 글꼴 자료를 선택하세요.")
    if hashlib.sha256(font.data).hexdigest() != font.sha256:
        raise LayerInputError("등록된 글꼴과 파일이 일치하지 않습니다.")
    return font.data, 0, font.sha256


def _draw_line(layer, cfg, data, index):
    heading = cfg["heading"].strip()
    body = "  ".join(s.strip() for s in (cfg["prefix"], cfg["content"]) if s.strip())
    if not cfg["content"].strip():
        raise LayerInputError("표시할 본문을 입력하거나 화면 표시를 끄세요.")
    with TTFont(io.BytesIO(data), fontNumber=index, lazy=True) as face:
        cmap = face.getBestCmap() or {}
        if any(ord(char) not in cmap for char in heading + body):
            raise LayerInputError("선택한 글꼴에서 지원하지 않는 문자가 있습니다.")
    base = ImageFont.truetype(
        io.BytesIO(data), cfg["font_size"], index=index, layout_engine=ImageFont.Layout.BASIC
    )
    shadow = cfg["shadow"]
    stroke = cfg.get("outline", 0)

    # Measure ink, including bearings, so a long identifier is never truncated.
    def measure(size):
        def part(text, pixels, color):
            font = base.font_variant(size=pixels)
            x0, y0, x1, y1 = font.getbbox(text, stroke_width=stroke)
            return text, font, color, (x0, y0), x1 - x0, y1 - y0

        parts = [part(body, size, cfg["color"])]
        if heading:
            parts.insert(0, part(heading, round(size * 0.9), cfg["heading_color"]))
        gap = size if heading else 0
        return parts, sum(p[4] for p in parts) + gap, max(p[5] for p in parts)

    low, high, fit = 16, cfg["font_size"], None
    while low <= high:
        size = (low + high) // 2
        parts, width, height = measure(size)
        if width + shadow <= cfg["width"] and height + shadow <= cfg["height"]:
            fit = size, parts, width
            low = size + 1
        else:
            high = size - 1
    if fit is None:
        raise LayerInputError("문구가 영역을 넘습니다. 영역을 넓히거나 문구를 줄이세요.")
    size, parts, width = fit
    pen = ImageDraw.Draw(layer)
    left = (cfg["width"] - width - shadow) // 2
    for i, (text, font, color, (x0, y0), w, h) in enumerate(parts):
        if i:
            x, y = left + size // 2, cfg["height"] // 2
            pen.line(
                (x, y - size // 4, x, y + size // 4), fill=cfg["heading_color"], width=max(1, size // 32)
            )
            left += size
        x = left - x0
        y = (cfg["height"] - h - shadow) // 2 - y0
        if shadow:
            pen.text((x + shadow, y + shadow), text, font=font, fill="#0D1B2080")
        pen.text((x, y), text, font=font, fill=color, stroke_width=stroke, stroke_fill="#000000")
        left += w
    return size


class TextRegionExecutor:
    @staticmethod
    def runtime_revision(definition, config):
        font = config["font_artifact_id"] or _system_font()[2]
        signature = hashlib.sha256(f"{RASTER}:{font}".encode()).hexdigest()[:24]
        return f"{definition.execution.revision}+raster:{signature}"

    def execute(self, context, config, typed_inputs):
        if typed_inputs:
            raise LayerInputError("문구 영역은 별도 미디어 입력을 받지 않습니다.")
        w, h = config["width"], config["height"]
        x, y = config["center_x"] - w // 2, config["center_y"] - h // 2
        if x < 0 or y < 0 or x + w > SIZE[0] or y + h > SIZE[1]:
            raise LayerInputError("문구 영역을 1080 × 1920 화면 안에 배치하세요.")
        font_id = config["font_artifact_id"]
        data, index, digest = _font_source(context, config)
        canvas = Image.new("RGBA", SIZE)
        size = None
        if config["visible"]:
            layer = Image.new("RGBA", (w, h))
            try:
                size = _draw_line(layer, config, data, index)
            except (OSError, TTLibError) as exc:
                raise LayerInputError("문구에 사용할 글꼴을 읽을 수 없습니다.") from exc
            canvas.alpha_composite(layer, (x, y))
        output = io.BytesIO()
        canvas.save(output, format="PNG")
        return _save(
            context,
            config,
            self.runtime_revision(context.definition, config),
            {font_id: "font"} if font_id else {},
            output.getvalue(),
            "image/png",
            "text-region.png",
            "문구 영역" if size else "숨긴 문구 영역",
            bounds=[x, y, w, h],
            font_sha256=digest,
            rendered_font_size=size,
        )


class PlaceRegionExecutor:
    @staticmethod
    def runtime_revision(definition, config):
        codecs = f"{Image.__version__}:{features.version('jpg')}:{features.version('webp')}"
        return (
            f"{definition.execution.revision}+pillow:{hashlib.sha256(codecs.encode()).hexdigest()[:16]}"
        )

    def execute(self, context, config, typed_inputs):
        port = context.definition.ports.inputs[0]
        if len(typed_inputs) != 1:
            raise LayerInputError("배치할 이미지 한 장을 연결하세요.")
        item = typed_inputs[0]
        ids = item.get("artifact_ids") or [item.get("artifact_id")]
        kind = port_type_registry.get(port.type).legacy_type
        if item.get("target_port") not in (None, port.key, "input-" + port.key, f"input-{kind}-0"):
            raise LayerInputError("원본 이미지 연결을 확인하세요.")
        if len(ids) != 1 or not ids[0]:
            raise LayerInputError("이미지 자료 한 장이 필요합니다.")
        source = context.require_artifact_store().read(ids[0])
        if source.type != "Image":
            raise LayerInputError("배치할 원본은 이미지여야 합니다.")
        canvas = Image.new("RGBA", SIZE)
        try:
            with Image.open(io.BytesIO(source.data), formats=["PNG", "JPEG", "WEBP"]) as original:
                if getattr(original, "is_animated", False):
                    raise LayerInputError("정지 이미지 한 장을 사용하세요.")
                if original.width * original.height > 32_000_000:
                    raise LayerInputError("원본 이미지는 3,200만 화소 이하여야 합니다.")
                image = ImageOps.exif_transpose(original)
                scale = config["scale_percent"]
                w, h = (max(1, (length * scale + 50) // 100) for length in image.size)
                x, y = config["center_x"] - w // 2, config["center_y"] - h // 2
                if x < 0 or y < 0 or x + w > SIZE[0] or y + h > SIZE[1]:
                    raise LayerInputError(
                        "이미지가 화면을 벗어납니다. 배율을 줄이거나 중심 위치를 옮기세요."
                    )
                if config["visible"]:
                    layer = image.convert("RGBA").resize((w, h), Image.Resampling.LANCZOS)
                    canvas.alpha_composite(layer, (x, y))
                original_size = list(image.size)
        except (OSError, SyntaxError, Image.DecompressionBombError) as exc:
            raise LayerInputError("정지 PNG, JPEG 또는 WebP 원본을 확인하세요.") from exc
        output = io.BytesIO()
        canvas.save(output, format="PNG")
        return _save(
            context,
            config,
            self.runtime_revision(context.definition, config),
            {ids[0]: context.definition.artifact_contract.input_roles[port.type]},
            output.getvalue(),
            "image/png",
            "image-region.png",
            "이미지 영역" if config["visible"] else "숨긴 이미지 영역",
            bounds=[x, y, w, h],
            original_size=original_size,
        )


def _ports(definition, inputs):
    ports = {p.key: [] for p in definition.ports.inputs}
    for item in inputs:
        handle = item.get("target_port")
        for i, port in enumerate(definition.ports.inputs):
            kind = port_type_registry.get(port.type).legacy_type
            if handle in (port.key, "input-" + port.key, f"input-{kind}-{i}"):
                values = item.get("artifact_ids") or [item.get("artifact_id")]
                if len(values) != 1 or not values[0]:
                    raise LayerInputError("각 연결에 자료 하나가 필요합니다.")
                ports[port.key].extend(values)
                break
        else:
            raise LayerInputError("바탕 영상과 영역 레이어 연결을 확인하세요.")
    if len(ports["background"]) != 1 or not ports["layers"]:
        raise LayerInputError("세로 바탕 영상 하나와 영역 레이어가 하나 이상 필요합니다.")
    return ports["background"][0], ports["layers"]


def _stack(store, layer_ids):
    combined = Image.new("RGBA", SIZE)
    for key in layer_ids:
        image = store.read(key)
        if image.type != "Image":
            raise LayerInputError("영역 레이어는 이미지여야 합니다.")
        try:
            with Image.open(io.BytesIO(image.data), formats=["PNG"]) as src:
                if src.size != SIZE or src.is_animated or not src.has_transparency_data:
                    raise LayerInputError("1080 × 1920 크기의 투명 PNG 한 장을 연결하세요.")
                rgba = src.convert("RGBA")
                if rgba.getextrema()[3][0] == 255:
                    raise LayerInputError("바탕 영상을 모두 가리는 불투명 이미지입니다.")
                combined.alpha_composite(rgba)
        except (OSError, SyntaxError, Image.DecompressionBombError) as exc:
            raise LayerInputError("영역 이미지를 읽을 수 없습니다.") from exc
    return combined


class OverlayLayersExecutor:
    @staticmethod
    def runtime_revision(definition, config):
        raster = hashlib.sha256(RASTER.encode()).hexdigest()[:12]
        return f"{definition.execution.revision}+ffmpeg:{_renderer_revision()[1]}+raster:{raster}"

    def execute(self, context, config, typed_inputs):
        base_id, ids = _ports(context.definition, typed_inputs)
        store = context.require_artifact_store()
        source = store.read(base_id)
        if source.type not in {"Video", "FinalVideo"}:
            raise LayerInputError("바탕 입력에 영상을 연결하세요.")
        context.report_progress(10, "표시 순서대로 영역 결합")
        combined = _stack(store, ids)
        with TemporaryDirectory() as temp:
            folder = Path(temp)
            base = write_media_artifact(folder, source, 0)
            try:
                stream = video_stream(probe_media(base))
            except (RuntimeError, ValueError) as exc:
                raise LayerInputError("바탕 영상을 읽을 수 없습니다.") from exc
            if (stream["width"], stream["height"]) != SIZE:
                raise LayerInputError("1080 × 1920 세로 바탕 영상을 사용하세요.")
            out = folder / "layers.mp4"
            overlay = folder / "layers.png"
            combined.save(overlay)
            context.report_progress(30, "바탕 영상에 영역 적용")
            try:
                run_media_command(
                    [
                        "ffmpeg",
                        "-v",
                        "error",
                        "-nostdin",
                        "-i",
                        str(base),
                        "-i",
                        str(overlay),
                        "-filter_complex",
                        "[0:v:0][1:v:0]overlay=0:0:repeatlast=1[out]",
                        "-map",
                        "[out]",
                        "-map",
                        "0:a?",
                        "-c:a",
                        "copy",
                        "-c:v",
                        "libx264",
                        "-threads",
                        "4",
                        "-preset",
                        "veryfast",
                        "-crf",
                        "15",
                        "-pix_fmt",
                        "yuv420p",
                        "-fps_mode",
                        "passthrough",
                        "-movflags",
                        "+faststart",
                        str(out),
                    ],
                    timeout=1800,
                )
                rendered = video_stream(probe_media(out))
                if stream.get("nb_frames") and stream["nb_frames"] != rendered.get("nb_frames"):
                    raise LayerRenderError("영역 합성 전후 프레임 수가 다릅니다.")
            except (RuntimeError, ValueError) as exc:
                raise LayerRenderError(str(exc)) from exc
            roles = context.definition.artifact_contract.input_roles
            lineage = {base_id: roles["media.video.v1"], **dict.fromkeys(ids, roles["media.image.v1"])}
            return _save(
                context,
                config,
                self.runtime_revision(context.definition, config),
                lineage,
                out.read_bytes(),
                "video/mp4",
                out.name,
                "템플릿 영역 합성",
                layer_ids=ids,
                ffmpeg_version=_renderer_revision()[0],
                audio_policy="copy",
                duration_ms=round(float(rendered["duration"]) * 1000),
            )
