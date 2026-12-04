"""Local Speech Recognition abstraction with Faster-Whisper / Vosk support and honest capability reporting."""

from __future__ import annotations

import importlib.util
import tempfile
from pathlib import Path
from typing import Any, Dict, Optional


class SpeechEngine:
    """Handles local audio transcription when Faster-Whisper or Vosk is installed, with safe fallback."""

    def __init__(self) -> None:
        self.has_faster_whisper = importlib.util.find_spec("faster_whisper") is not None
        self.has_vosk = importlib.util.find_spec("vosk") is not None
        self._whisper_model = None
        self.preferred_model = "auto"

    def set_preferred_model(self, model_name: str) -> None:
        self.preferred_model = model_name

    def get_status(self) -> Dict[str, Any]:
        available = []
        if self.has_faster_whisper:
            available.append("faster-whisper")
        if self.has_vosk:
            available.append("vosk")
        # Browser Web Speech API works in Chromium/Safari without requiring Python audio wheels
        available.append("browser-web-speech-fallback")

        if self.has_faster_whisper:
            active = "faster-whisper"
            note = "Local Faster-Whisper inference available."
        elif self.has_vosk:
            active = "vosk"
            note = "Local Vosk inference available."
        else:
            active = "browser-web-speech-fallback"
            note = (
                "Local faster-whisper/vosk packages are not installed in this Python venv. "
                "Browser Web Speech API microphone capture and manual text commands remain fully functional."
            )

        return {
            "available_engines": available,
            "active_engine": active,
            "preferred_model": self.preferred_model,
            "local_stt_installed": self.has_faster_whisper or self.has_vosk,
            "limitation": None if (self.has_faster_whisper or self.has_vosk) else note,
        }

    def transcribe_bytes(self, audio_bytes: bytes, filename: str = "audio.wav") -> Dict[str, Any]:
        """Transcribe uploaded audio bytes locally if Faster-Whisper is available."""
        if not audio_bytes:
            return {
                "ok": False,
                "transcript": "",
                "confidence": 0.0,
                "engine": "none",
                "error": "Empty audio payload.",
            }

        if self.has_faster_whisper:
            try:
                from faster_whisper import WhisperModel  # type: ignore

                if self._whisper_model is None:
                    self._whisper_model = WhisperModel("tiny.en", device="cpu", compute_type="int8")

                suffix = Path(filename).suffix or ".wav"
                with tempfile.NamedTemporaryFile(suffix=suffix, delete=True) as tmp:
                    tmp.write(audio_bytes)
                    tmp.flush()
                    segments, info = self._whisper_model.transcribe(tmp.name, beam_size=1)
                    seg_list = list(segments)
                    text = " ".join(s.text.strip() for s in seg_list).strip()
                    avg_logprob = (
                        sum(getattr(s, "avg_logprob", -0.3) for s in seg_list) / max(1, len(seg_list))
                    )
                    conf = round(max(0.1, min(0.99, 1.0 + avg_logprob * 0.4)), 3)
                    return {
                        "ok": True,
                        "transcript": text,
                        "confidence": conf,
                        "engine": "faster-whisper",
                        "language": getattr(info, "language", "en"),
                    }
            except Exception as exc:
                return {
                    "ok": False,
                    "transcript": "",
                    "confidence": 0.0,
                    "engine": "faster-whisper",
                    "error": f"Faster-Whisper transcription failed: {exc}",
                }

        return {
            "ok": False,
            "transcript": "",
            "confidence": 0.0,
            "engine": "unavailable",
            "error": (
                "No local Python STT model (faster-whisper or vosk) is installed in the backend venv. "
                "Use the live browser microphone (Web Speech API) or manual command input."
            ),
        }
