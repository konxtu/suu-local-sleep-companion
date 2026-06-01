from __future__ import annotations

import hashlib
import json
import os
import sys
import tempfile
import threading
import time
import traceback
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from huggingface_hub import hf_hub_download
from pydantic import BaseModel


ROOT_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = Path(os.environ.get("IRODORI_TTS_REPO_DIR", ROOT_DIR / "third_party" / "Irodori-TTS"))
if str(REPO_DIR) not in sys.path:
    sys.path.insert(0, str(REPO_DIR))

CHECKPOINT = os.environ.get("IRODORI_TTS_CHECKPOINT", "kizuna-intelligence/Irodori-TTS-500M-v3-int4")
CHECKPOINT_FILE = os.environ.get("IRODORI_TTS_CHECKPOINT_FILE", "model.safetensors")


def env_bool(name: str, default: bool = False) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value not in {"0", "false", "False", "no", "No", ""}


def checkpoint_suggests_lite(checkpoint: str = CHECKPOINT) -> bool:
    normalized = checkpoint.replace("-", "").replace("_", "").lower()
    return "int4" in normalized or "lite" in normalized


def checkpoint_supports_caption_conditioning(checkpoint: str = CHECKPOINT) -> bool:
    normalized = checkpoint.replace("-", "").replace("_", "").lower()
    return "voicedesign" in normalized or "lite" in normalized or "int4" in normalized


LITE_MODE = os.environ.get("IRODORI_TTS_LITE", "auto").strip().lower()
LITE_ENABLED = LITE_MODE in {"1", "true", "yes", "on"} or (
    LITE_MODE == "auto" and checkpoint_suggests_lite()
)
LITE_PATCHED = False
LITE_CONFIG: dict[str, Any] = {}

if LITE_ENABLED:
    try:
        import irodori_tts_lite  # type: ignore[import-not-found]  # noqa: E402

        duration_donor = os.environ.get("IRODORI_TTS_LITE_DURATION_DONOR")
        LITE_CONFIG = {
            "use_fused": env_bool("IRODORI_TTS_LITE_USE_FUSED", True),
            "force_fp16": env_bool("IRODORI_TTS_LITE_FORCE_FP16", True),
            "pack_rtn_extras": env_bool("IRODORI_TTS_LITE_PACK_RTN_EXTRAS", True),
            "codec_int4": env_bool("IRODORI_TTS_LITE_CODEC_INT4", True),
        }
        if duration_donor:
            LITE_CONFIG["duration_donor"] = duration_donor
        irodori_tts_lite.configure(**LITE_CONFIG)
        irodori_tts_lite.patch()
        LITE_PATCHED = True
    except Exception as exc:
        raise RuntimeError(
            "IRODORI_TTS_LITE is enabled but Irodori-TTS-Lite could not be loaded. "
            "Install it into the same Python environment with "
            "`pip install git+https://github.com/kizuna-intelligence/Irodori-TTS-Lite.git`."
        ) from exc

from irodori_tts.inference_runtime import (  # noqa: E402
    InferenceRuntime,
    RuntimeKey,
    SamplingRequest,
    default_runtime_device,
    resolve_cfg_scales,
    save_wav,
)


HOST = os.environ.get("IRODORI_TTS_HOST", "127.0.0.1")
PORT = int(os.environ.get("IRODORI_TTS_PORT", "8880"))
CODEC_REPO = os.environ.get("IRODORI_TTS_CODEC_REPO", "Aratako/Semantic-DACVAE-Japanese-32dim")
DEVICE = os.environ.get("IRODORI_TTS_DEVICE", default_runtime_device())
MODEL_PRECISION = os.environ.get("IRODORI_TTS_MODEL_PRECISION", "fp16" if LITE_ENABLED else "fp32")
CODEC_PRECISION = os.environ.get("IRODORI_TTS_CODEC_PRECISION", "fp16" if LITE_ENABLED else "fp32")
DEFAULT_SECONDS = float(os.environ.get("IRODORI_TTS_SECONDS", "8"))
DEFAULT_STEPS = int(os.environ.get("IRODORI_TTS_STEPS", "12"))
DEFAULT_SEED = int(os.environ.get("IRODORI_TTS_SEED", "4107"))
DEFAULT_CFG_TEXT = float(os.environ.get("IRODORI_TTS_CFG_TEXT", "2.5"))
DEFAULT_CFG_CAPTION = float(os.environ.get("IRODORI_TTS_CFG_CAPTION", "2.8"))
DEFAULT_CFG_SPEAKER = float(os.environ.get("IRODORI_TTS_CFG_SPEAKER", "5.0"))
DEFAULT_GUIDANCE_MODE = os.environ.get("IRODORI_TTS_GUIDANCE_MODE", "independent")
LOCAL_REFERENCE_WAV = ROOT_DIR / "local" / "reference-voices" / "suu_reference.wav"
LOCAL_REFERENCE_ALT_WAV = ROOT_DIR / "local" / "reference-voices" / "reference.wav"
LOCAL_REFERENCE_LATENT = ROOT_DIR / "local" / "reference-voices" / "suu_reference.pt"


def resolve_reference_path(value: str | None) -> str | None:
    if not value:
        return None
    path = Path(value).expanduser()
    if not path.is_absolute():
        path = ROOT_DIR / path
    return str(path)


DEFAULT_REF_WAV = resolve_reference_path(os.environ.get("IRODORI_TTS_REF_WAV")) or (
    str(LOCAL_REFERENCE_WAV)
    if LOCAL_REFERENCE_WAV.is_file()
    else str(LOCAL_REFERENCE_ALT_WAV)
    if LOCAL_REFERENCE_ALT_WAV.is_file()
    else None
)
DEFAULT_REF_LATENT = resolve_reference_path(os.environ.get("IRODORI_TTS_REF_LATENT")) or (
    str(LOCAL_REFERENCE_LATENT) if LOCAL_REFERENCE_LATENT.is_file() else None
)
REQUIRE_REFERENCE_DEFAULT = "0" if checkpoint_supports_caption_conditioning() else "1"
REQUIRE_REFERENCE = os.environ.get("IRODORI_TTS_REQUIRE_REF", REQUIRE_REFERENCE_DEFAULT) not in {
    "0",
    "false",
    "False",
}
DEFAULT_MAX_REF_SECONDS = float(os.environ.get("IRODORI_TTS_MAX_REF_SECONDS", "18"))
DEFAULT_SPEAKER_KV_SCALE = os.environ.get("IRODORI_TTS_SPEAKER_KV_SCALE")
DEFAULT_SPEAKER_KV_MIN_T = os.environ.get("IRODORI_TTS_SPEAKER_KV_MIN_T")
DEFAULT_SPEAKER_KV_MAX_LAYERS = os.environ.get("IRODORI_TTS_SPEAKER_KV_MAX_LAYERS")
CACHE_DIR = Path(os.environ.get("IRODORI_TTS_CACHE_DIR", ROOT_DIR / ".cache" / "irodori-tts"))
EAGER_LOAD = os.environ.get("IRODORI_TTS_EAGER_LOAD", "1") not in {"0", "false", "False"}


VOICE_CAPTIONS = {
    "suu_sleep_female": "落ち着いた女性の声で、近い距離感になりすぎず、やわらかく静かに、寝る前の低刺激な朗読として自然に読み上げてください。",
    "suu_sleep_neutral": "中性的で落ち着いた声で、感情を大きく動かさず、夜に合う低い音量感でゆっくり自然に読み上げてください。",
    "suu_whisper_soft": "ささやきすぎず息っぽさを少し含む、静かでやわらかな声。眠りを妨げないように抑制して読み上げてください。",
    "suu_story_low": "大人向けの寝物語に合う低刺激な朗読声。明るすぎず暗すぎず、一定の速度で穏やかに読み上げてください。",
    "suu_custom_saved": "ユーザーが保存した声の説明に従って、夜に合う低刺激な読み上げをしてください。",
}


class SpeechRequest(BaseModel):
    model: str | None = None
    voice: str = "suu_sleep_female"
    voice_description: str | None = None
    input: str
    response_format: str | None = "wav"
    speed: float | None = 1.0
    seconds: float | None = None
    num_steps: int | None = None
    seed: int | None = None
    ref_wav: str | None = None
    ref_latent: str | None = None


class RuntimeState:
    def __init__(self) -> None:
        self._runtime: InferenceRuntime | None = None
        self._runtime_lock = threading.Lock()
        self._synthesis_lock = threading.Lock()
        self._status_lock = threading.Lock()
        self._checkpoint_path: str | None = None
        self.started_at = time.time()
        self.started_perf = time.perf_counter()
        self.loaded_at: float | None = None
        self.load_seconds: float | None = None
        self.loading_started_at: float | None = None
        self.load_source: str | None = None
        self.load_attempts = 0
        self.startup_load_error: dict[str, Any] | None = None
        self.last_load_error: dict[str, Any] | None = None
        self.first_ready_at: float | None = None
        self.counters: dict[str, int] = {
            "health": 0,
            "voices": 0,
            "warmup": 0,
            "speech": 0,
            "speechFailures": 0,
            "cacheHits": 0,
            "cacheHitAfterWait": 0,
            "cacheMisses": 0,
            "synthesisQueued": 0,
            "synthesisStarted": 0,
            "synthesisSucceeded": 0,
            "synthesisFailed": 0,
        }
        self.waiting_synthesis = 0
        self.active_synthesis = False
        self.active_synthesis_request_id: int | None = None
        self.active_synthesis_text_chars: int | None = None
        self.active_synthesis_started_at: float | None = None
        self.last_synthesis_started_at: float | None = None
        self.last_synthesis_completed_at: float | None = None
        self.last_synthesis_seconds: float | None = None
        self.last_synthesis_error: dict[str, Any] | None = None
        self.last_synthesis_success: dict[str, Any] | None = None
        self._next_synthesis_request_id = 0

    def synthesis_lock(self) -> threading.Lock:
        return self._synthesis_lock

    def record_counter(self, name: str) -> None:
        with self._status_lock:
            self.counters[name] = self.counters.get(name, 0) + 1

    def summarize_exception(self, exc: BaseException) -> dict[str, Any]:
        return {
            "type": exc.__class__.__name__,
            "message": str(exc),
            "at": time.time(),
            "tracebackTail": traceback.format_exc(limit=8).strip().splitlines()[-24:],
        }

    def record_load_start(self, source: str) -> None:
        with self._status_lock:
            self.load_attempts += 1
            self.loading_started_at = time.time()
            self.load_source = source

    def record_load_success(self, started: float) -> None:
        with self._status_lock:
            self.loaded_at = time.time()
            self.load_seconds = time.perf_counter() - started
            self.loading_started_at = None
            self.last_load_error = None
            self.startup_load_error = None
            if self.first_ready_at is None:
                self.first_ready_at = self.loaded_at

    def record_load_failure(self, source: str, exc: BaseException) -> None:
        summary = self.summarize_exception(exc)
        with self._status_lock:
            self.loading_started_at = None
            self.last_load_error = summary
            if source == "startup":
                self.startup_load_error = summary

    def eager_load(self) -> None:
        try:
            self.get_runtime(source="startup")
        except Exception as exc:
            print("[irodori] eager runtime load failed:", repr(exc), file=sys.stderr)
            traceback.print_exc()

    def checkpoint_path(self) -> str:
        if self._checkpoint_path is not None:
            return self._checkpoint_path

        checkpoint = CHECKPOINT
        checkpoint_path = Path(checkpoint).expanduser()
        if checkpoint_path.is_file():
            self._checkpoint_path = str(checkpoint_path)
            return self._checkpoint_path

        if checkpoint.startswith("hf://"):
            parts = checkpoint.removeprefix("hf://").split("/")
            if len(parts) < 2:
                raise ValueError("IRODORI_TTS_CHECKPOINT hf:// value must include at least org/repo")
            repo_id = "/".join(parts[:2])
            filename = "/".join(parts[2:]) or CHECKPOINT_FILE
            self._checkpoint_path = hf_hub_download(repo_id=repo_id, filename=filename)
            return self._checkpoint_path

        self._checkpoint_path = hf_hub_download(repo_id=checkpoint, filename=CHECKPOINT_FILE)
        return self._checkpoint_path

    def runtime_key(self) -> RuntimeKey:
        return RuntimeKey(
            checkpoint=self.checkpoint_path(),
            model_device=DEVICE,
            codec_repo=CODEC_REPO,
            model_precision=MODEL_PRECISION,
            codec_device=DEVICE,
            codec_precision=CODEC_PRECISION,
            codec_deterministic_encode=True,
            codec_deterministic_decode=True,
            enable_watermark=False,
            compile_model=False,
            compile_dynamic=False,
        )

    def get_runtime(self, source: str = "request") -> InferenceRuntime:
        if self._runtime is not None:
            return self._runtime

        with self._runtime_lock:
            if self._runtime is not None:
                return self._runtime

            started = time.perf_counter()
            self.record_load_start(source)
            try:
                runtime = InferenceRuntime.from_key(self.runtime_key())
            except Exception as exc:
                self.record_load_failure(source, exc)
                raise
            self._runtime = runtime
            self.record_load_success(started)
            return runtime

    def queue_synthesis(self) -> int:
        with self._status_lock:
            self._next_synthesis_request_id += 1
            request_id = self._next_synthesis_request_id
            self.waiting_synthesis += 1
            self.counters["synthesisQueued"] += 1
            return request_id

    def record_cache_hit(self, waited: bool = False) -> None:
        with self._status_lock:
            if waited:
                self.waiting_synthesis = max(0, self.waiting_synthesis - 1)
                self.counters["cacheHitAfterWait"] += 1
            else:
                self.counters["cacheHits"] += 1

    def start_synthesis(self, request_id: int, text_chars: int) -> None:
        now = time.time()
        with self._status_lock:
            self.waiting_synthesis = max(0, self.waiting_synthesis - 1)
            self.active_synthesis = True
            self.active_synthesis_request_id = request_id
            self.active_synthesis_text_chars = text_chars
            self.active_synthesis_started_at = now
            self.last_synthesis_started_at = now
            self.counters["cacheMisses"] += 1
            self.counters["synthesisStarted"] += 1

    def finish_synthesis(self, request_id: int, metadata: dict[str, Any]) -> None:
        now = time.time()
        with self._status_lock:
            self.active_synthesis = False
            self.active_synthesis_request_id = None
            text_chars = self.active_synthesis_text_chars
            self.active_synthesis_text_chars = None
            self.active_synthesis_started_at = None
            self.last_synthesis_completed_at = now
            self.last_synthesis_seconds = metadata.get("synthesisSeconds")
            self.last_synthesis_error = None
            self.counters["synthesisSucceeded"] += 1
            self.last_synthesis_success = {
                "requestId": request_id,
                "textChars": text_chars,
                "completedAt": now,
                "synthesisSeconds": metadata.get("synthesisSeconds"),
                "sampleRate": metadata.get("sampleRate"),
                "seed": metadata.get("seed"),
            }

    def fail_synthesis(self, request_id: int, exc: BaseException) -> None:
        summary = self.summarize_exception(exc)
        with self._status_lock:
            self.active_synthesis = False
            self.active_synthesis_request_id = None
            self.active_synthesis_text_chars = None
            self.active_synthesis_started_at = None
            self.last_synthesis_completed_at = time.time()
            self.last_synthesis_error = {
                **summary,
                "requestId": request_id,
            }
            self.counters["synthesisFailed"] += 1
            self.counters["speechFailures"] += 1

    def fail_speech(self, exc: BaseException) -> None:
        summary = self.summarize_exception(exc)
        with self._status_lock:
            self.counters["speechFailures"] += 1
            self.last_synthesis_error = summary

    def cancel_queued_synthesis(self) -> None:
        with self._status_lock:
            self.waiting_synthesis = max(0, self.waiting_synthesis - 1)

    def status(self) -> dict[str, Any]:
        ref_status = reference_status()
        reference_ready = ref_status in {"ref_wav", "ref_latent", "caption_conditioned"} or (
            ref_status == "no_reference_debug" and not REQUIRE_REFERENCE
        )
        with self._status_lock:
            loaded = self._runtime is not None
            loading = self.loading_started_at is not None
            if loaded:
                runtime_status = "ready"
            elif loading:
                runtime_status = "loading"
            elif self.last_load_error is not None:
                runtime_status = "load_failed"
            else:
                runtime_status = "not_loaded"

            readiness_issues = []
            if not loaded:
                readiness_issues.append(runtime_status)
            if not reference_ready:
                readiness_issues.append(ref_status)

            ready = loaded and reference_ready
            aggregate_status = "ready" if ready else (
                "reference_not_ready" if loaded and not reference_ready else runtime_status
            )
            busy_seconds = (
                time.time() - self.active_synthesis_started_at
                if self.active_synthesis_started_at is not None
                else None
            )

            return {
                "live": True,
                "ready": ready,
                "status": aggregate_status,
                "runtimeStatus": runtime_status,
                "readinessIssues": readiness_issues,
                "pid": os.getpid(),
                "host": HOST,
                "port": PORT,
                "startedAt": self.started_at,
                "uptimeSeconds": time.perf_counter() - self.started_perf,
                "loaded": loaded,
                "loadedAt": self.loaded_at,
                "loadSeconds": self.load_seconds,
                "load": {
                    "eager": EAGER_LOAD,
                    "attempts": self.load_attempts,
                    "source": self.load_source,
                    "loading": loading,
                    "loadingStartedAt": self.loading_started_at,
                    "lastError": self.last_load_error,
                    "startupError": self.startup_load_error,
                    "firstReadyAt": self.first_ready_at,
                },
                "repoDir": str(REPO_DIR),
                "checkpoint": CHECKPOINT,
                "checkpointFile": CHECKPOINT_FILE,
                "codecRepo": CODEC_REPO,
                "device": DEVICE,
                "deviceGuidance": device_guidance(),
                "lite": {
                    "enabled": LITE_ENABLED,
                    "patched": LITE_PATCHED,
                    "config": LITE_CONFIG,
                },
                "modelPrecision": MODEL_PRECISION,
                "codecPrecision": CODEC_PRECISION,
                "seconds": DEFAULT_SECONDS,
                "numSteps": DEFAULT_STEPS,
                "cacheDir": str(CACHE_DIR),
                "refWav": DEFAULT_REF_WAV,
                "refLatent": DEFAULT_REF_LATENT,
                "requiresReference": REQUIRE_REFERENCE and not supports_caption_conditioning(),
                "referenceStatus": ref_status,
                "voiceDesign": supports_caption_conditioning(),
                "requests": dict(self.counters),
                "synthesis": {
                    "busy": self.active_synthesis,
                    "inFlight": 1 if self.active_synthesis else 0,
                    "waiting": self.waiting_synthesis,
                    "activeRequestId": self.active_synthesis_request_id,
                    "activeTextChars": self.active_synthesis_text_chars,
                    "activeStartedAt": self.active_synthesis_started_at,
                    "busySeconds": busy_seconds,
                    "lastStartedAt": self.last_synthesis_started_at,
                    "lastCompletedAt": self.last_synthesis_completed_at,
                    "lastSeconds": self.last_synthesis_seconds,
                    "lastSuccess": self.last_synthesis_success,
                    "lastError": self.last_synthesis_error,
                },
                "startupLoadError": self.startup_load_error,
                "lastSynthesisError": self.last_synthesis_error,
            }


state = RuntimeState()
app = FastAPI(title="suu Irodori-TTS local server")


def supports_caption_conditioning() -> bool:
    return checkpoint_supports_caption_conditioning()


def device_guidance() -> str | None:
    device = DEVICE.lower()
    if device == "mps":
        return (
            "macOS MPS/Metal can hard-exit Python on some Irodori/PyTorch failures. "
            "If Vite reports ECONNREFUSED after the server looked healthy, restart "
            "npm run tts:irodori with IRODORI_TTS_DEVICE=cpu to confirm whether the "
            "Apple GPU path is the crash source."
        )
    if device.startswith("cuda"):
        return (
            "If the process exits under CUDA, check system GPU memory and driver logs; "
            "lower IRODORI_TTS_SECONDS / IRODORI_TTS_STEPS or test IRODORI_TTS_DEVICE=cpu."
        )
    if device == "cpu":
        return "CPU mode is slower but usually the safest diagnostic mode for crash isolation."
    return None


def reference_status(
    ref_wav: str | None = DEFAULT_REF_WAV,
    ref_latent: str | None = DEFAULT_REF_LATENT,
) -> str:
    if ref_latent:
        if not Path(ref_latent).is_file():
            return "invalid_ref_latent"
        return "ref_latent"
    if ref_wav:
        if not Path(ref_wav).is_file():
            return "invalid_ref_wav"
        return "ref_wav"
    if supports_caption_conditioning():
        return "caption_conditioned"
    if REQUIRE_REFERENCE:
        return "missing_required_reference"
    return "no_reference_debug"


def cache_key(req: SpeechRequest) -> str:
    ref_wav = req.ref_wav or DEFAULT_REF_WAV
    ref_latent = req.ref_latent or DEFAULT_REF_LATENT
    ref_state = reference_status(ref_wav, ref_latent)
    payload = {
        "checkpoint": CHECKPOINT,
        "codecRepo": CODEC_REPO,
        "voice": req.voice,
        "voiceDescription": req.voice_description,
        "text": req.input.strip(),
        "seconds": req.seconds or DEFAULT_SECONDS,
        "steps": req.num_steps or DEFAULT_STEPS,
        "cfgText": DEFAULT_CFG_TEXT,
        "cfgCaption": DEFAULT_CFG_CAPTION,
        "cfgSpeaker": DEFAULT_CFG_SPEAKER,
        "guidance": DEFAULT_GUIDANCE_MODE,
        "audioFormat": "wav-pcm16-v2",
        "seed": req.seed,
        "refWav": ref_wav,
        "refLatent": ref_latent,
        "speakerKvScale": DEFAULT_SPEAKER_KV_SCALE,
    }
    return hashlib.sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def synthesize_to_file(req: SpeechRequest, output_path: Path) -> dict[str, Any]:
    runtime = state.get_runtime()
    caption = (
        req.voice_description.strip()
        if req.voice_description and req.voice_description.strip()
        else VOICE_CAPTIONS.get(req.voice, VOICE_CAPTIONS["suu_sleep_female"])
    )
    ref_wav = req.ref_wav or DEFAULT_REF_WAV
    ref_latent = req.ref_latent or DEFAULT_REF_LATENT
    ref_state = reference_status(ref_wav, ref_latent)
    use_speaker = bool(runtime.model_cfg.use_speaker_condition)
    use_caption = bool(
        runtime.model_cfg.use_caption_condition and caption is not None and str(caption).strip()
    )
    cfg_text, cfg_caption, cfg_speaker, messages = resolve_cfg_scales(
        cfg_guidance_mode=DEFAULT_GUIDANCE_MODE,
        cfg_scale_text=DEFAULT_CFG_TEXT,
        cfg_scale_caption=DEFAULT_CFG_CAPTION,
        cfg_scale_speaker=DEFAULT_CFG_SPEAKER,
        cfg_scale=None,
        use_caption_condition=use_caption,
        use_speaker_condition=use_speaker,
    )
    speaker_kv_scale = None
    if DEFAULT_SPEAKER_KV_SCALE and use_speaker:
        speaker_kv_scale = float(DEFAULT_SPEAKER_KV_SCALE)
    speaker_kv_min_t = None if DEFAULT_SPEAKER_KV_MIN_T is None else float(DEFAULT_SPEAKER_KV_MIN_T)
    speaker_kv_max_layers = (
        None if DEFAULT_SPEAKER_KV_MAX_LAYERS is None else int(DEFAULT_SPEAKER_KV_MAX_LAYERS)
    )

    if use_speaker and ref_state.startswith("invalid_"):
        raise ValueError(
            f"Irodori reference is not readable: {ref_state}. "
            "Fix IRODORI_TTS_REF_WAV / IRODORI_TTS_REF_LATENT before starting a sleep session."
        )

    if use_speaker and REQUIRE_REFERENCE and not (ref_wav or ref_latent):
        raise ValueError(
            "Irodori base v2 requires IRODORI_TTS_REF_WAV or IRODORI_TTS_REF_LATENT. "
            "Set a consent-safe reference voice, or set IRODORI_TTS_REQUIRE_REF=0 only for debugging."
        )

    started = time.perf_counter()
    result = runtime.synthesize(
        SamplingRequest(
            text=req.input,
            caption=caption,
            ref_wav=ref_wav if use_speaker else None,
            ref_latent=ref_latent if use_speaker else None,
            no_ref=not use_speaker or not (ref_wav or ref_latent),
            num_candidates=1,
            decode_mode="sequential",
            seconds=float(req.seconds or DEFAULT_SECONDS),
            max_ref_seconds=DEFAULT_MAX_REF_SECONDS,
            num_steps=int(req.num_steps or DEFAULT_STEPS),
            cfg_scale_text=cfg_text,
            cfg_scale_caption=cfg_caption,
            cfg_scale_speaker=cfg_speaker,
            cfg_guidance_mode=DEFAULT_GUIDANCE_MODE,
            speaker_kv_scale=speaker_kv_scale,
            speaker_kv_min_t=speaker_kv_min_t if speaker_kv_scale is not None else None,
            speaker_kv_max_layers=speaker_kv_max_layers,
            seed=DEFAULT_SEED if req.seed is None else req.seed,
            trim_tail=True,
        ),
        log_fn=None,
    )
    save_wav(output_path, result.audio, result.sample_rate)

    return {
        "sampleRate": result.sample_rate,
        "seed": result.used_seed,
        "synthesisSeconds": time.perf_counter() - started,
        "totalToDecode": result.total_to_decode,
        "stageTimings": result.stage_timings,
        "messages": [*messages, *result.messages],
    }


@app.on_event("startup")
def startup() -> None:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    if EAGER_LOAD:
        threading.Thread(target=state.eager_load, name="irodori-eager-load", daemon=True).start()


@app.get("/v1/health")
def health() -> dict[str, Any]:
    state.record_counter("health")
    return state.status()


@app.post("/v1/warmup")
def warmup() -> dict[str, Any]:
    state.record_counter("warmup")
    try:
        state.get_runtime(source="warmup")
    except Exception as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return state.status()


@app.get("/v1/audio/voices")
def voices() -> dict[str, Any]:
    state.record_counter("voices")
    return {
        "object": "list",
        "data": [
            {
                "id": voice_id,
                "name": voice_id.replace("_", " "),
                "caption": caption,
            }
            for voice_id, caption in VOICE_CAPTIONS.items()
        ],
    }


@app.post("/v1/audio/speech")
def speech(req: SpeechRequest) -> FileResponse:
    state.record_counter("speech")
    text = req.input.strip()
    if not text:
        raise HTTPException(status_code=400, detail="input is required")

    key = cache_key(req)
    cached_path = CACHE_DIR / f"{key}.wav"
    meta_path = CACHE_DIR / f"{key}.json"
    if cached_path.is_file():
        state.record_cache_hit()
        return FileResponse(
            cached_path,
            media_type="audio/wav",
            headers={
                "X-Irodori-Cache": "hit",
                "Cache-Control": "no-store",
            },
        )

    tmp_path = Path(tempfile.gettempdir()) / f"suu-irodori-{key}.wav"
    request_id = state.queue_synthesis()
    started_synthesis = False
    try:
        with state.synthesis_lock():
            if cached_path.is_file():
                state.record_cache_hit(waited=True)
                return FileResponse(
                    cached_path,
                    media_type="audio/wav",
                    headers={
                        "X-Irodori-Cache": "hit-after-wait",
                        "Cache-Control": "no-store",
                    },
                )

            started_synthesis = True
            state.start_synthesis(request_id, len(text))
            metadata = synthesize_to_file(req, tmp_path)
            tmp_path.replace(cached_path)
            meta_path.write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
            state.finish_synthesis(request_id, metadata)
    except Exception as exc:
        if started_synthesis:
            state.fail_synthesis(request_id, exc)
        else:
            state.cancel_queued_synthesis()
            state.fail_speech(exc)
        if tmp_path.exists():
            tmp_path.unlink()
        print("[irodori] speech synthesis failed:", repr(exc), file=sys.stderr)
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    return FileResponse(
        cached_path,
        media_type="audio/wav",
        headers={
            "X-Irodori-Cache": "miss",
            "Cache-Control": "no-store",
        },
    )


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host=HOST, port=PORT, log_level="info")
