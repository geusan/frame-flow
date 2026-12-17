"""Composite still photographs on the background video's clock."""

from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

from ..media_tools import (
    probe_media,
    run_media_command,
    video_stream,
    write_media_artifact,
)
from .render import ENCODE, masks
from .support import (
    PortraitEngineError,
    PortraitExecutor,
    PortraitInputError,
    intervals,
    sources,
)


def photo_overlay(folder, base, badge, detail, out, cfg):
    d = cfg["diameter"]
    if cfg["x"] + d > 1080 or cfg["y"] + d > 1920:
        raise PortraitInputError("원형 사진이 1080 × 1920 화면을 벗어납니다.")
    ranges = intervals(cfg["upper_segments"])
    for path in {badge, detail}:
        try:
            with Image.open(path) as image:
                if image.width * image.height > 24_000_000 or getattr(
                    image, "is_animated", False
                ):
                    raise PortraitInputError("24MP 이하의 정지 사진을 사용하세요.")
                image.verify()
        except (OSError, SyntaxError, Image.DecompressionBombError) as exc:
            raise PortraitInputError("사진을 읽을 수 없습니다.") from exc

    stream = video_stream(probe_media(base))
    duration = float(stream.get("duration") or 0)
    if not 0 < duration <= 1800 or (ranges and ranges[-1][1] > duration):
        raise PortraitInputError("최대 30분인 배경 영상 안에 해설 구간을 지정하세요.")
    masks(folder, cfg)
    show = "+".join(f"gte(t,{a})*lt(t,{b})" for a, b in ranges) or "0"
    # Crop before scaling so both photos keep their proportions. FFmpeg holds
    # the single masked frame on each secondary input until the plate ends.
    side = f"min(iw,ih)/{cfg['badge_zoom']}"
    filters = (
        "[0:v]setpts=PTS-STARTPTS,fps=30,scale=1080:1920:force_original_aspect_ratio=increase,"
        "crop=1080:1920,setsar=1[plate];"
        f"[1:v]crop=w='{side}':h='{side}':y='(ih-oh)*{cfg['badge_focus']}',"
        f"scale={d}:{d}:out_color_matrix=bt709,"
        "format=yuv420p,setsar=1[face];"
        "[2:v]crop=w='min(iw,ih*1080/750)':h='min(ih,iw*750/1080)':"
        f"y='(ih-oh)*{cfg['upper_focus']}',scale=1080:750:out_color_matrix=bt709,"
        "format=yuv420p,setsar=1[photo];"
        "[face][3:v]alphamerge[badge];[photo][4:v]alphamerge[big];"
        f"[plate][badge]overlay=x={cfg['x']}:y={cfg['y']}:enable='not({show})'[small];"
        f"[small][big]overlay=x=0:y={cfg['upper_y']}:enable='{show}'[result]"
    )
    files = (base, badge, detail, folder / "circle.pgm", folder / "upper.pgm")
    command = ["ffmpeg", "-v", "error", "-filter_complex_threads", "3"]
    for path in files:
        command.extend(["-i", str(path)])
    command.extend(["-filter_complex", filters, "-map", "[result]", *ENCODE, str(out)])
    try:
        run_media_command(command, timeout=max(150, int(duration * 8)))
    except RuntimeError as exc:
        raise PortraitEngineError(str(exc)) from exc
    rendered = float(video_stream(probe_media(out))["duration"])
    if abs(rendered - duration) > 0.04:
        raise PortraitEngineError("Photo overlay duration mismatch")
    return rendered


class OverlayPhotos(PortraitExecutor):
    def execute(self, context, config, inputs):
        assets = sources(context, inputs)
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            paths = {
                key: write_media_artifact(folder, asset, index)
                for index, (key, asset) in enumerate(assets.items())
            }
            out = folder / "photos.mp4"
            context.report_progress(12, "원형 사진과 해설 사진 배치")
            duration = photo_overlay(
                folder,
                paths["background"],
                paths["badge"],
                paths.get("detail", paths["badge"]),
                out,
                config,
            )
            return self.save(
                context,
                config,
                assets,
                out.read_bytes(),
                "video/mp4",
                out.name,
                "정지 사진 합성 화면",
                {
                    "duration_ms": round(duration * 1000),
                    "fps": 30,
                    "audio_policy": "silent",
                },
            )
