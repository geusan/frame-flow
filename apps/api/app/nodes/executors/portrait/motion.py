"""Speech timing to a camera-independent 30 fps performance."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from ..media_tools import run_media_command, write_media_artifact
from .support import PortraitExecutor, PortraitInputError, intervals, sources

# Aperture in rig pixels, rounding and spread per Korean medial vowel.
VOWELS = [
    (18, 0, 0.08),
    (13, 0, 0.46),
    (17, 0, 0.05),
    (12, 0, 0.54),
    (17, 0.1, 0),
    (11, 0, 0.52),
    (16, 0.09, 0),
    (12, 0, 0.46),
    (10, 0.92, 0),
    (17, 0.24, 0),
    (12, 0.36, 0.21),
    (9, 0.46, 0.22),
    (10, 0.92, 0),
    (8, 1, 0),
    (16, 0.21, 0),
    (11, 0.27, 0.39),
    (8, 0.66, 0.10),
    (8, 0.99, 0),
    (6, 0.12, 0.39),
    (7, 0.04, 0.61),
    (7, 0, 0.86),
]
CHANNELS = [
    "aperture",
    "rounded",
    "spread",
    "pressed",
    "brow",
    "frown",
    "smile",
    "blink",
    "gaze_x",
    "gaze_y",
    "pitch",
    "yaw",
    "roll",
    "lean",
    "breath",
    "sway",
    "lift",
    "tilt",
    "neck_x",
    "neck_y",
    "swing",
    "effort",
    "inhale",
    "twist",
]


def blur(a, sigma):
    radius = int(3 * sigma) + 1
    k = np.exp(-0.5 * (np.arange(-radius, radius + 1) / sigma) ** 2)
    return np.convolve(np.pad(a, radius, mode="edge"), k / k.sum(), mode="valid")


def track(samples, timing, cfg):
    n = (len(samples) + 799) // 800
    if not 1 <= n <= 54000:
        raise PortraitInputError("Use a narration between one frame and 30 minutes.")
    frame = np.arange(n)
    t = frame / 30
    pcm = np.pad(samples, (0, n * 800 - len(samples))).reshape(n, 800)
    rms = np.sqrt((pcm**2).mean(axis=1))
    level = np.clip(
        (rms - 0.045 * np.percentile(rms, 95)) / max(0.005, np.percentile(rms, 90)),
        0,
        1,
    )
    energy = blur(level, 2.8)
    # Preserve contact for bilabial consonants. For unaligned audio use the
    # speech envelope; never infer that a guessed vowel was provider timing.
    gap = 14 * np.sqrt(level)
    rounded = np.zeros(n)
    spread = np.zeros(n)
    press = np.zeros(n)
    for char, start, end in timing:
        if len(char) != 1 or not "가" <= char <= "힣":
            continue
        v = ord(char) - 44032
        a = max(0, round(start * 30))
        b = min(n, max(a + 1, round(end * 30)))
        if b <= a:
            continue
        g, r, s = VOWELS[v // 28 % 21]
        gap[a:b] = g * (0.6 + 0.4 * level[a:b])
        rounded[a:b] = r
        spread[a:b] = s
        if v // 588 in {6, 7, 8, 17}:
            press[a : a + max(1, (b - a) // 5)] = 1
        if v % 28 in {16, 17, 18}:
            press[b - max(1, (b - a) // 5) : b] = 1
    listening = np.zeros(n)
    for start, end in intervals(cfg["listen_segments"]):
        listening[(t >= start) & (t < end)] = 1
    quiet = blur(listening, 3)
    press = np.maximum(press, blur(press, 0.8))
    gate = cfg["mouth"] * (1 - listening)
    gap = blur(gap * (1 - press), 0.72) * (1 - press) * gate
    rounded = blur(rounded, 1.1) * gate
    spread = blur(spread, 1.1) * gate
    press *= gate
    # Pauses and phrase attacks drive expression; slower clavicle motion lags
    # head movement. Blinks use a short close, asymmetric release and jitter.
    exp = cfg["expression"]
    head = cfg["head"]
    shoulders = cfg["shoulders"]
    pulse = energy - blur(energy, 9)
    emphasis = blur(energy, 5)
    blink = np.zeros(n)
    rate = cfg["blinks_per_minute"]
    if rate:
        rng = np.random.default_rng(1791)
        pos = 30 * 44 / rate
        while pos < n:
            x = np.arange(max(0, int(pos) - 5), min(n, int(pos) + 10))
            blink[x] = np.exp(-(((x - pos) / np.where(x < pos, 1.9, 3.25)) ** 2))
            pos += 1800 / rate * rng.uniform(0.73, 1.26)
    sin = np.sin
    nod = head * (
        0.88 * sin(t * 3.8) + 0.48 * sin(t * 1.47) - 2.4 * pulse + quiet * 0.8
    )
    turn = head * (1.1 * sin(t * 1.67) + 0.46 * sin(t * 4.1) + 1.25 * quiet)
    tilt = head * (0.88 * sin(t * 1.13) + 0.62 * sin(t * 2.37))
    rise = exp * (0.08 + 0.44 * energy + 0.76 * pulse - 0.19 * quiet)
    knit = exp * (
        0.07 + 0.22 * emphasis + 0.51 * quiet + 0.23 * (cfg["mood"] == "집중")
    )
    smile = exp * (
        0.1
        + 0.23 * sin(1.39 * t) * energy
        + 0.32 * (cfg["mood"] == "미소")
        - 0.16 * quiet
    )
    breath = shoulders * 1.92 * sin(t * 1.73)
    sway = shoulders * (4.2 * sin(t * 1.12 - 0.37) + 1.8 * sin(t * 2.5))
    lift = shoulders * (1.78 * sin(t * 1.74) + 1.67 * pulse)
    gaze = exp * (0.9 * np.tanh(3 * sin(t * 2.31)) - 0.55 * turn + 1.4 * quiet)
    rows = np.column_stack(
        (
            gap,
            rounded,
            spread,
            press,
            rise,
            knit,
            smile,
            blink,
            gaze,
            exp * (-0.53 * nod - quiet),
            nod,
            turn,
            tilt,
            head * (5 * sin(t * 1.3) + 4 * emphasis),
            breath,
            sway,
            lift,
            shoulders * 2.57 * sin(t * 1.6),
            1.4 * turn,
            1.7 * nod,
            0.13 * sway,
            energy * (1 - quiet),
            breath,
            0.17 * sway,
        )
    )
    return np.round(rows, 5)


class SpeechMotion(PortraitExecutor):
    def execute(self, context, config, inputs):
        assets = sources(context, inputs)
        audio = assets["audio"]
        timing = audio.metadata_json.get("character_times", [])
        with TemporaryDirectory() as folder:
            path = write_media_artifact(Path(folder), audio, 0)
            raw = Path(folder) / "voice.raw"
            run_media_command(
                [
                    "ffmpeg",
                    "-v",
                    "error",
                    "-i",
                    str(path),
                    "-vn",
                    "-ac",
                    "1",
                    "-ar",
                    "24000",
                    "-t",
                    "1801",
                    "-f",
                    "f32le",
                    str(raw),
                ]
            )
            frames = track(np.fromfile(raw, dtype="<f4"), timing, config)
        if not np.isfinite(frames).all():
            raise PortraitInputError("Invalid levels in narration")
        data = json.dumps(
            {"fps": 30, "channels": CHANNELS, "frames": frames.tolist()},
            separators=(",", ":"),
        ).encode()
        mode = "한국어 발음 시각" if timing else "음성 크기"
        return self.save(
            context,
            config,
            assets,
            data,
            "application/json",
            "performance.json",
            "표정과 발화 모션",
            {
                "frame_count": len(frames),
                "fps": 30,
                "summary": f"{len(frames) / 30:.2f}초 · {mode} 기준 · 시선과 상체 연동",
            },
        )
