"""Bounded native mesh renderer and a separate silent video compositor."""

import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from ..media_tools import (
    media_duration_seconds,
    probe_media,
    run_media_command,
    video_stream,
    write_media_artifact,
)
from .motion import CHANNELS
from .support import (
    PortraitEngineError,
    PortraitExecutor,
    PortraitInputError,
    intervals,
    sources,
)

ENCODE = [
    "-an",
    "-c:v",
    "libx264",
    "-threads",
    "4",
    "-crf",
    "15",
    "-preset",
    "veryfast",
    "-pix_fmt",
    "yuv420p",
    "-color_trc",
    "bt709",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-movflags",
    "+faststart",
]


def program():
    exe = shutil.which("ff-portrait")
    if not exe:
        raise PortraitEngineError(
            "Install ff-portrait on the worker or rebuild the API image."
        )
    return exe


def native_input(blob, motion, hair):
    if len(
        blob
    ) != 4 + 249 * 283 * 4 + 1080 * 750 * 4 + 570 * 580 * 3 or not blob.startswith(
        b"AVR1"
    ):
        raise PortraitInputError("Invalid portrait rig")
    depth = np.frombuffer(blob, dtype="<f4", count=249 * 283, offset=4)
    if not np.isfinite(depth).all() or np.abs(depth).max() > 210:
        raise PortraitInputError("Invalid portrait depth")
    if motion.get("fps") != 30 or motion.get("channels") != CHANNELS:
        raise PortraitInputError("Unexpected motion format")
    frames = np.asarray(motion.get("frames"), dtype="<f8")
    if (
        frames.ndim != 2
        or not 1 <= len(frames) <= 54000
        or frames.shape[1] != 24
        or not np.isfinite(frames).all()
    ):
        raise PortraitInputError("Invalid avatar performance")
    limits = [
        21,
        1.1,
        1.1,
        1.1,
        2,
        2,
        2,
        1,
        4,
        4,
        5,
        5,
        5,
        16,
        5,
        10,
        5,
        6,
        8,
        8,
        4,
        1,
        5,
        4,
    ]
    if (np.abs(frames) > limits).any() or frames[:, [0, 1, 2, 3, 7]].min() < 0:
        raise PortraitInputError("Movement exceeds the bounds of the facial rig")
    return (
        blob[4:]
        + np.column_stack((frames, np.full(len(frames), hair))).astype("<f8").tobytes()
    )


class RenderPortrait(PortraitExecutor):
    @staticmethod
    def runtime_revision(definition, config):
        digest = hashlib.sha256(Path(program()).read_bytes()).hexdigest()[:16]
        return PortraitExecutor.runtime_revision(definition, config) + "+mesh:" + digest

    def execute(self, context, config, inputs):
        assets = sources(context, inputs)
        motion = json.loads(assets["motion"].data)
        payload = native_input(assets["rig"].data, motion, config["hair_motion"])
        count = len(motion["frames"])
        context.report_progress(10, f"아바타 렌더 시작 · {count} 프레임")
        with TemporaryDirectory() as folder:
            path = Path(folder) / "avatar.mp4"
            with (Path(folder) / "motion").open("w+b") as stream:
                stream.write(payload)
                stream.seek(0)
                with subprocess.Popen(
                    [program()], stdin=stream, stdout=subprocess.PIPE
                ) as engine:
                    try:
                        subprocess.run(
                            [
                                "ffmpeg",
                                "-v",
                                "error",
                                "-f",
                                "rawvideo",
                                "-pix_fmt",
                                "rgb24",
                                "-s",
                                "1080x750",
                                "-framerate",
                                "30",
                                "-i",
                                "pipe:0",
                                "-vf",
                                "scale=out_color_matrix=bt709:out_range=tv",
                                *ENCODE,
                                str(path),
                            ],
                            stdin=engine.stdout,
                            check=True,
                            timeout=max(120, count // 3),
                        )
                    except (subprocess.SubprocessError, OSError) as exc:
                        raise PortraitEngineError(
                            "Avatar encoder did not finish"
                        ) from exc
                    finally:
                        engine.stdout.close()
                        try:
                            engine.wait(timeout=3)
                        except subprocess.TimeoutExpired:
                            engine.kill()
                            engine.wait()
                    if engine.returncode != 0:
                        raise PortraitEngineError("Avatar mesh renderer failed")
            if int(video_stream(probe_media(path)).get("nb_frames", 0)) != count:
                raise PortraitEngineError("Incomplete portrait video")
            return self.save(
                context,
                config,
                assets,
                path.read_bytes(),
                "video/mp4",
                "avatar.mp4",
                "아바타 상반신",
                {
                    "frame_count": count,
                    "fps": 30,
                    "duration_ms": round(count * 1000 / 30),
                    "audio_policy": "silent",
                },
            )


def masks(folder, cfg):
    d = cfg["diameter"]
    y, x = np.ogrid[:d, :d]
    radius = np.hypot(x - d / 2, y - d / 2)
    circle = np.clip(d / 2 - radius, 0, 1)
    upper = np.ones((750, 1080))
    # Preserve the two labels in the existing news template. These coordinates
    # are normalized to the slot, independent of the full-frame placement.
    if cfg["layout"] == "뉴스 프레임":
        dx = np.maximum(0, abs(x * 396 / d - 198) - 94)
        dy = abs(y * 396 / d - 377)
        circle *= np.clip(np.hypot(dx, dy) - 31, 0, 1)
        upper[24:80, 32:172] = 0
        upper *= np.clip((744 - np.arange(750)[:, None]) / 63, 0, 1)
    for name, mat in [("circle", circle), ("upper", upper)]:
        (folder / (name + ".pgm")).write_bytes(
            f"P5\n{mat.shape[1]} {mat.shape[0]}\n255\n".encode()
            + np.uint8(mat * 255).tobytes()
        )


def overlay(folder, base, avatar, out, cfg):
    w = cfg["diameter"]
    if cfg["x"] + w > 1080 or cfg["y"] + w > 1920:
        raise PortraitInputError(
            "원형 위치와 크기를 1080 × 1920 화면 안으로 지정하세요."
        )
    ranges = intervals(cfg["upper_segments"])
    show = "+".join(f"gte(t,{a:.5f})*lt(t,{b:.5f})" for a, b in ranges) or "0"
    if cfg["layout"] == "상반신":
        show = "1"
    masks(folder, cfg)
    duration = media_duration_seconds(probe_media(avatar))
    if duration > 1800.04:
        raise PortraitInputError("Avatar exceeds 30 minutes")
    # Framesync repeats the last frame of a shorter background. The performance
    # clock owns the output duration, so the separate mux never cuts speech.
    chain = (
        "[0:v]setpts=PTS-STARTPTS,fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,tpad=stop_mode=clone:stop=-1[plate];"
        "[1:v]setpts=PTS-STARTPTS,fps=30,scale=1080:750,setsar=1,split=2[head][torso];"
        f"[head]crop=714:714:174:0,scale={w}:{w},format=yuv420p[face];"
        "[face][2:v]alphamerge[badge];[torso][3:v]alphamerge[big];"
        f"[plate][badge]overlay=x={cfg['x']}:y={cfg['y']}:enable='not({show})'[small];"
        f"[small][big]overlay=x=0:y={cfg['upper_y']}:enable='{show}'[result]"
    )
    run_media_command(
        [
            "ffmpeg",
            "-v",
            "error",
            "-filter_complex_threads",
            "3",
            "-i",
            str(base),
            "-i",
            str(avatar),
            "-i",
            str(folder / "circle.pgm"),
            "-i",
            str(folder / "upper.pgm"),
            "-filter_complex",
            chain,
            "-map",
            "[result]",
            "-frames:v",
            str(round(duration * 30)),
            *ENCODE,
            str(out),
        ],
        timeout=max(150, int(duration * 8)),
    )
    return duration


class OverlayPortrait(PortraitExecutor):
    def execute(self, context, config, inputs):
        assets = sources(context, inputs)
        with TemporaryDirectory() as f:
            folder = Path(f)
            base = write_media_artifact(folder, assets["background"], 0)
            avatar = write_media_artifact(folder, assets["avatar"], 1)
            out = folder / "news.mp4"
            context.report_progress(12, "원형 및 상반신 배치")
            duration = overlay(folder, base, avatar, out, config)
            if abs(media_duration_seconds(probe_media(out)) - duration) > 0.04:
                raise PortraitEngineError("Composite duration mismatch")
            return self.save(
                context,
                config,
                assets,
                out.read_bytes(),
                "video/mp4",
                "news.mp4",
                "아바타가 포함된 뉴스",
                {
                    "duration_ms": round(duration * 1000),
                    "fps": 30,
                    "audio_policy": "silent",
                },
            )
