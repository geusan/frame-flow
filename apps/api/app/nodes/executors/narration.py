import re
from pathlib import Path
from tempfile import TemporaryDirectory

from ...providers_narration import MODEL, MediaProviderError, TimedSpeechService
from .media_tools import media_duration_seconds, probe_media
from .performance_transfer import _runtime_revision, _store
from .text_support import input_lineage


class Narrate:
    @staticmethod
    def runtime_revision(definition, config):
        return _runtime_revision(definition)

    def execute(self, context, config, inputs):
        text = context.prompt.strip()
        if not 1 <= len(text) <= 5000:
            raise MediaProviderError("Connect a script between 1 and 5000 characters.")
        if not re.fullmatch(
            r"[a-zA-Z0-9_-]{1,128}", config["voice_id"]
        ) or not re.fullmatch("[a-z]{2}", config["language_code"]):
            raise MediaProviderError("Invalid voice ID or two-letter language code")
        service = TimedSpeechService()
        tasks = context.require_provider_tasks()
        ids, roles = input_lineage(context, inputs)
        try:
            service.validate_voice(config["voice_id"])
            tasks.claim("elevenlabs", "narration", resumable=False)
            try:
                audio, timing = service.synthesize(
                    text=text,
                    voice_id=config["voice_id"],
                    language_code=config["language_code"],
                    seed=config["seed"],
                    voice_settings={
                        k: config[k]
                        for k in (
                            "speed",
                            "stability",
                            "similarity_boost",
                            "style",
                            "use_speaker_boost",
                        )
                    },
                )
            except MediaProviderError as exc:
                if exc.rejected:
                    tasks.remember("elevenlabs", "narration", "rejected")
                raise
            tasks.remember("elevenlabs", "narration", audio.request_id)
        finally:
            service.close()
        with TemporaryDirectory() as folder:
            path = Path(folder) / "voice.mp3"
            path.write_bytes(audio.content)
            duration = media_duration_seconds(probe_media(path))
        return _store(
            context,
            config,
            audio.content,
            kind="audio",
            mime=audio.content_type,
            filename="narration.mp3",
            inputs=ids,
            roles=roles,
            request_id="elevenlabs:narration:" + audio.request_id,
            metadata={
                "provider": "elevenlabs",
                "exact_model_id": MODEL,
                "voice_id": config["voice_id"],
                "duration_ms": round(duration * 1000),
                "character_times": timing,
                "usage": audio.usage,
                "provider_request_id": audio.request_id,
            },
        )
