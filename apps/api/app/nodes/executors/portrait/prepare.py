"""Fit the three-quarter portrait rig to a matched neutral/open pair."""

import hashlib
import io

import numpy as np
from PIL import Image, ImageOps

from ....motion_extraction import _ensure_model
from .support import PortraitExecutor, PortraitInputError


def pixels(data, mode="RGB"):
    with Image.open(io.BytesIO(data)) as im:
        if im.width * im.height > 24000000 or min(im.size) < 160:
            raise PortraitInputError("Use a 160 px or larger portrait under 24 MP")
        return np.array(ImageOps.exif_transpose(im).convert(mode))


def detect(photo):
    import mediapipe as mp

    opts = mp.tasks.vision.HolisticLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(_ensure_model())),
        output_segmentation_mask=True,
        min_face_detection_confidence=0.25,
        min_pose_detection_confidence=0.2,
    )
    with mp.tasks.vision.HolisticLandmarker.create_from_options(opts) as detector:
        r = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=photo))
        if len(r.face_landmarks) < 468 or r.segmentation_mask is None:
            raise PortraitInputError(
                "얼굴과 어깨가 선명한 한 사람의 사진이 필요합니다."
            )
        h, w = photo.shape[:2]
        points = np.array(
            [(p.x * w, p.y * h, -p.z * w) for p in r.face_landmarks], dtype=np.float32
        )
        return points, r.segmentation_mask.numpy_view().squeeze().copy()


def geometry(points):
    # Weak-perspective depth from the visible face, then a gradual falloff
    # towards the ears and the back of the head. Rasterize on a 3 px grid.
    import cv2

    mesh = np.zeros((249, 283, 2), np.float32)
    for x, y, z in points[:468]:
        i, j = round((x - 184) / 3), round((y - 2) / 3)
        if 0 <= i < 283 and 0 <= j < 249 and (x > 480 or z > -78):
            mesh[j, i] += (z, 1)
    zz, weight = cv2.split(cv2.GaussianBlur(mesh, (0, 0), 5))
    y, x = np.mgrid[2:747:3, 184:1031:3]
    prior = np.clip(-0.0016 * (x - 518) ** 2 - 0.0011 * (y - 260) ** 2, -185, 0)
    return np.clip((zz + prior * 0.001) / (weight + 0.001), -210, 110).astype("<f4")


class PreparePortrait(PortraitExecutor):
    @staticmethod
    def runtime_revision(definition, config):
        import mediapipe as mp

        digest = hashlib.sha256(_ensure_model().read_bytes()).hexdigest()[:16]
        return f"{definition.execution.revision}+mediapipe:{mp.__version__}:{digest}"

    def execute(self, context, config, inputs):
        import cv2

        from .support import sources

        assets = sources(context, inputs)
        photo = pixels(assets["portrait"].data)
        opened = pixels(assets["mouth"].data)
        if photo.shape != opened.shape:
            raise PortraitInputError(
                "열린 입 사진은 원본과 같은 구도와 해상도로 연결하세요."
            )
        context.report_progress(10, "얼굴 기준점과 인물 영역 추출")
        points, alpha = detect(photo)
        # Mouth and eye corners constrain the original three-quarter rig. Refuse
        # a poor fit so an unrelated expression cannot drift over the face.
        anchor = points[[33, 263, 13], :2].copy()
        template = np.float32([[411, 265], [604, 232], [515, 424]])
        transform, _ = cv2.estimateAffinePartial2D(anchor, template, method=cv2.LMEDS)
        if transform is None or not np.isfinite(transform).all():
            raise PortraitInputError("얼굴 기준점을 찾지 못했습니다.")
        points[:, :2] = cv2.transform(points[None, :, :2], transform)[0]
        points[:, 2] *= np.linalg.norm(transform[0, :2])
        if np.max(np.linalg.norm(points[[33, 263, 13], :2] - template, axis=1)) > 14:
            raise PortraitInputError(
                "현재 리그에는 왼쪽을 살짝 향한 원본 아바타 구도가 필요합니다."
            )

        def fit(a):
            return cv2.warpAffine(
                a,
                transform,
                (1080, 750),
                flags=cv2.INTER_CUBIC,
                borderMode=cv2.BORDER_REPLICATE,
            )

        base = fit(photo)
        teeth = fit(opened)[12:592, 240:810].copy()
        if "matte" in assets:
            mask = pixels(assets["matte"].data, "L")
            if mask.shape != base.shape[:2]:
                raise PortraitInputError(
                    "정밀 마스크는 맞춤 화면 크기 1080 × 750이어야 합니다."
                )
        else:
            mask = np.uint8(np.clip(fit(alpha) * 255, 0, 255))
        if config["edge_softness"]:
            mask = cv2.GaussianBlur(mask, (0, 0), config["edge_softness"])
        if mask[345, 520] < 150:
            raise PortraitInputError("인물 마스크가 얼굴과 맞지 않습니다.")
        depth = geometry(points)
        preview = cv2.imencode(".png", np.dstack((base[:, :, ::-1], mask)))[1].tobytes()
        # Fixed-size little endian stream; no external files or pickle.
        blob = (
            b"AVR1"
            + depth.tobytes()
            + base.tobytes()
            + mask.tobytes()
            + teeth.tobytes()
        )
        return self.save(
            context,
            config,
            assets,
            blob,
            "application/octet-stream",
            "portrait.rig",
            "인물과 배경 분리",
            {
                "landmarks": len(points),
                "mask_source": "supplied" if "matte" in assets else "mediapipe",
            },
            preview,
        )
