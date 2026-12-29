"""Independent time and framing transforms for video with optional synchronous audio."""

from pathlib import Path
from tempfile import TemporaryDirectory
from threading import BoundedSemaphore

from .media_segments import SegmentError, segment_revision, store_segment
from .media_tools import (
    media_duration_seconds,
    probe_media,
    run_media_command,
    video_stream,
    write_media_artifact,
)

# A slate can fan out to many shots reading the same large source. Acquire before
# loading bytes so the worker holds at most two of these transforms at a time.
_render_slots = BoundedSemaphore(2)


class VideoRenderError(RuntimeError):
    retryable = True


def _transform(context, config, inputs, operation, filename):
    sources = context.require_artifact_store().read_inputs(inputs)
    if len(sources) != 1 or sources[0].type not in {"Video", "FinalVideo"}:
        raise SegmentError("영상 한 개를 연결하세요.")
    source = sources[0]
    with TemporaryDirectory(prefix="frameflow-clip-") as temp:
        directory = Path(temp)
        path = write_media_artifact(directory, source, 0)
        output = directory / filename
        try:
            info = probe_media(path)
            stream = video_stream(info)
            duration = round(
                float(stream.get("duration") or media_duration_seconds(info)) * 1000
            )
        except (RuntimeError, ValueError) as exc:
            raise SegmentError("원본 동영상을 읽을 수 없습니다.") from exc
        args, expected_ms = operation(path, duration, config)
        context.report_progress(20, "구간 영상 렌더링")
        try:
            run_media_command(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-nostdin",
                    *args,
                    "-map",
                    "0:v:0",
                    "-map",
                    "0:a:0?",
                    "-c:v",
                    "libx264",
                    "-threads",
                    "3",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "18",
                    "-pix_fmt",
                    "yuv420p",
                    "-movflags",
                    "+faststart",
                    str(output),
                ],
                timeout=600,
            )
            result = probe_media(output)
            frame = video_stream(result)
            actual_ms = round(
                float(frame.get("duration") or media_duration_seconds(result)) * 1000
            )
            has_audio = any(item["codec_type"] == "audio" for item in result["streams"])
            if abs(actual_ms - expected_ms) > 100 or (
                not has_audio
                and any(item["codec_type"] == "audio" for item in info["streams"])
            ):
                raise VideoRenderError(
                    "구간 길이 또는 오디오 스트림 검증에 실패했습니다."
                )
        except (ValueError, RuntimeError) as exc:
            raise VideoRenderError(str(exc)) from exc
        return store_segment(
            context,
            config,
            output.read_bytes(),
            source=source,
            filename=filename,
            mime="video/mp4",
            metadata={
                "duration_ms": actual_ms,
                "width": frame["width"],
                "height": frame["height"],
                "has_audio": has_audio,
                "renderer_revision": segment_revision(context.definition, config),
            },
        )


def _extract(path, duration, config):
    start, length = config["start_ms"], config["duration_ms"]
    if start + length > duration:
        raise SegmentError("추출 구간이 원본 길이를 초과합니다.")
    return [
        "-ss",
        f"{start / 1000:.3f}",
        "-i",
        str(path),
        "-t",
        f"{length / 1000:.3f}",
        "-vf",
        "fps=24,pad=ceil(iw/2)*2:ceil(ih/2)*2",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
    ], length


def _frame(path, duration, config):
    zoom, focus = config["zoom"], config["focus_x"]
    # Crop before scaling so even a 4x close-up only allocates portrait-sized frames.
    scale = f"min(1080/iw,1920/ih)*{zoom}"
    vf = (
        "scale=trunc(iw*sar/2)*2:ih,setsar=1,"
        f"crop=w='min(iw,1080/({scale}))':h='min(ih,1920/({scale}))':"
        f"x='clip(iw*{focus}-ow/2,0,iw-ow)':y=(ih-oh)/2,"
        "scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,"
        "pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1"
    )
    return ["-i", str(path), "-vf", vf, "-c:a", "copy"], duration


class ExcerptExecutor:
    runtime_revision = staticmethod(segment_revision)

    def execute(self, context, config, inputs):
        with _render_slots:
            return _transform(context, config, inputs, _extract, "excerpt.mp4")


class ReframeExecutor:
    runtime_revision = staticmethod(segment_revision)

    def execute(self, context, config, inputs):
        with _render_slots:
            return _transform(context, config, inputs, _frame, "portrait.mp4")
