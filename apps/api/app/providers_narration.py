"""Timestamped synthesis, separate from speech-to-speech conversion."""

import base64
import hashlib
import math

import httpx

from .billing import ProviderCall
from .providers_performance import (
    ElevenLabsVoiceService,
    MediaProviderError,
    ProviderMedia,
)

MODEL = "eleven_multilingual_v2"


class TimedSpeechService(ElevenLabsVoiceService):
    def synthesize(self, *, voice_id, text, language_code, voice_settings, seed):
        charge = ProviderCall("elevenlabs", "text_to_speech", MODEL)
        try:
            response = self.client.post(
                f"{self.base}/v1/text-to-speech/{voice_id}/with-timestamps",
                params={"output_format": "mp3_44100_128"},
                headers={"xi-api-key": self.key},
                json={
                    "text": text,
                    "model_id": MODEL,
                    "language_code": language_code,
                    "voice_settings": voice_settings,
                    "seed": seed,
                },
            )
            response.raise_for_status()
        except httpx.HTTPError as exc:
            charge.failed(exc)
            status = (
                exc.response.status_code
                if isinstance(exc, httpx.HTTPStatusError)
                else "network"
            )
            raise MediaProviderError(
                f"ElevenLabs synthesis failed ({status}). Check provider history before retrying.",
                rejected=status in {400, 401, 402, 403, 404, 422},
            ) from exc
        request_id = response.headers.get("request-id") or response.headers.get(
            "x-request-id"
        )
        usage = {
            "character_cost": response.headers.get("character-cost"),
            "history_item_id": response.headers.get("history-item-id"),
        }
        charge.submitted(request_id or usage["history_item_id"])
        charge.complete(usage=usage)
        try:
            payload = response.json()
            data = base64.b64decode(payload["audio_base64"], validate=True)
            align = payload.get("normalized_alignment") or payload["alignment"]
            chars = align["characters"]
            times = list(
                zip(
                    chars,
                    align["character_start_times_seconds"],
                    align["character_end_times_seconds"],
                    strict=True,
                )
            )
            if (
                not data
                or not times
                or not all(
                    isinstance(c, str) and math.isfinite(e) and 0 <= s <= e
                    for c, s, e in times
                )
            ):
                raise ValueError()
        except (AttributeError, KeyError, ValueError, TypeError) as exc:
            raise MediaProviderError(
                "ElevenLabs returned invalid audio or character timing. Check the billed request before retrying."
            ) from exc
        rid = (
            request_id
            or usage["history_item_id"]
            or "response_" + hashlib.sha256(data).hexdigest()[:24]
        )
        return ProviderMedia(data, "audio/mpeg", rid, usage), times
