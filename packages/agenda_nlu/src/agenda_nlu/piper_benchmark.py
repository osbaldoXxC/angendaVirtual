"""Future local TTS benchmark; the injected host is responsible for isolation.

No engine is loaded here. The host must enforce no network, resource limits and
disposal of its copies; this module cannot verify the code executed by the host.
"""
from dataclasses import dataclass
import hashlib
import math
import time
from typing import Callable

PHRASES = (
    ("negacion", "No canceles la cita de Ximena."),
    ("horario", "La reunión es a las tres y media de la tarde."),
    ("nombres", "José y Citlali tienen una cita mañana."),
)
MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_AUDIO_SECONDS = 60.0


@dataclass(frozen=True)
class Artifact:
    data: bytes
    sha256: str

    def verify(self):
        return (type(self.data) is bytes and isinstance(self.sha256, str)
                and len(self.sha256) == 64
                and hashlib.sha256(self.data).hexdigest() == self.sha256)


@dataclass(frozen=True)
class LicenseEvidence:
    # Evidence integrity is not a legal or provenance determination.
    source: str
    document: Artifact

    def verify(self):
        return (isinstance(self.source, str) and bool(self.source.strip())
                and isinstance(self.document, Artifact) and self.document.verify())


@dataclass
class Synthesis:
    audio: bytearray
    duration_seconds: float
    first_audio_seconds: float
    peak_memory_bytes: int
    memory_scope: str


def _number(value, *, positive=False):
    return (type(value) in (int, float) and math.isfinite(value)
            and (value > 0 if positive else value >= 0))


def benchmark(*, engine: Artifact, voice: Artifact, config: Artifact,
              engine_license: LicenseEvidence, voice_license: LicenseEvidence,
              host: Callable, host_audit: str):
    """Run fixed synthetic inputs only; return metrics, never synthesized audio.

    Host receives phrase, artifact bytes, max bytes and max seconds and returns
    Synthesis. It must enforce limits during generation; checks here are only
    postconditions, not a sandbox or timeout. CPU excludes child processes.
    Peak memory and initial latency are supplied by the host.
    """
    artifacts = (engine, voice, config)
    if (not all(isinstance(item, Artifact) and item.verify() for item in artifacts)
            or not isinstance(engine_license, LicenseEvidence) or not engine_license.verify()
            or not isinstance(voice_license, LicenseEvidence) or not voice_license.verify()
            or not isinstance(host_audit, str) or not host_audit.strip()
            or not callable(host)):
        raise ValueError("Unverified artifacts, license evidence or host audit")

    results = []
    for case_id, phrase in PHRASES:
        output = None
        start = time.monotonic()
        cpu_start = time.process_time()
        try:
            output = host(phrase, engine.data, voice.data, config.data,
                          MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS)
            elapsed = time.monotonic() - start
            cpu = time.process_time() - cpu_start
            if (not isinstance(output, Synthesis) or type(output.audio) is not bytearray
                    or not 0 < len(output.audio) <= MAX_AUDIO_BYTES
                    or not _number(output.duration_seconds, positive=True)
                    or output.duration_seconds > MAX_AUDIO_SECONDS
                    or not _number(output.first_audio_seconds)
                    or output.first_audio_seconds > elapsed
                    or type(output.peak_memory_bytes) is not int or output.peak_memory_bytes < 0
                    or not isinstance(output.memory_scope, str) or not output.memory_scope.strip()):
                raise ValueError("Invalid or out-of-bounds synthesis")
            results.append({"case": case_id, "latency_seconds": elapsed,
                            "first_audio_seconds": output.first_audio_seconds,
                            "duration_seconds": output.duration_seconds,
                            "real_time_factor": elapsed / output.duration_seconds,
                            "process_cpu_seconds": cpu,
                            "peak_memory_bytes": output.peak_memory_bytes,
                            "memory_scope": output.memory_scope})
        finally:
            if isinstance(output, Synthesis) and type(output.audio) is bytearray:
                output.audio[:] = b'\x00' * len(output.audio)
                output.audio.clear()
    return {"status": "measured_by_injected_host", "locale": "es-MX",
            "artifact_sha256": {"engine": engine.sha256, "voice": voice.sha256,
                                "config": config.sha256},
            "license_evidence": {
                "engine": {"source": engine_license.source, "sha256": engine_license.document.sha256},
                "voice": {"source": voice_license.source, "sha256": voice_license.document.sha256}},
            "host_audit": host_audit, "cases": results,
            "limitations": ["No human quality assessment", "Process CPU excludes child processes",
                            "Host must enforce isolation, resource limits and disposal",
                            "Cost and coexistence with other services not measured"]}
