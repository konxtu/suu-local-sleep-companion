import type { SessionPhase, TTSProvider } from "../types";
import {
  assertLocalTtsAvailable,
  createLocalTtsHttpError,
  LocalTtsProviderError,
  normalizeLocalTtsError,
  noteLocalTtsFailure,
  noteLocalTtsSuccess,
} from "./localTtsHealth";

function envString(key: string, fallback: string): string {
  const value = (import.meta.env as Record<string, string | undefined> | undefined)?.[key];
  return value?.trim() || fallback;
}

function envNumber(key: string, fallback: number): number {
  const value = Number((import.meta.env as Record<string, string | undefined> | undefined)?.[key]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function estimateSpeechDuration(text: string, speed = 0.86): number {
  return Math.max(3, Math.ceil(text.length / 5.3 / Math.max(speed, 0.5)));
}

function targetIrodoriSeconds(text: string, speed: number, phase: SessionPhase): number {
  const estimated = estimateSpeechDuration(text, speed);
  const phaseMax: Record<SessionPhase, number> = {
    talk: 26,
    onset: 30,
    taper: 24,
    drift: 16,
  };
  const phaseMin: Record<SessionPhase, number> = {
    talk: 9,
    onset: 10,
    taper: 8,
    drift: 7,
  };

  return Math.min(phaseMax[phase], Math.max(phaseMin[phase], Math.ceil(estimated * 1.35 + 3)));
}

function hashText(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export class OpenAICompatibleTTSProvider implements TTSProvider {
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly voice: string;
  private readonly voiceDescription: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly seed: number;
  private readonly fetchImpl: typeof fetch;
  private readonly nowMs: () => number;
  private readonly createObjectUrl: (blob: Blob) => string;

  constructor(options?: {
    baseUrl?: string;
    model?: string;
    voice?: string;
    voiceDescription?: string;
    apiKey?: string;
    timeoutMs?: number;
    seed?: number;
    fetchImpl?: typeof fetch;
    nowMs?: () => number;
    createObjectUrl?: (blob: Blob) => string;
  }) {
    this.baseUrl = options?.baseUrl ?? envString("VITE_LOCAL_TTS_BASE_URL", "/local-tts/v1");
    this.model = options?.model ?? envString("VITE_LOCAL_TTS_MODEL", "irodori-base-v2-ref");
    this.voice = options?.voice ?? envString("VITE_LOCAL_TTS_VOICE", "suu_sleep_female");
    this.voiceDescription =
      options?.voiceDescription ??
      envString(
        "VITE_LOCAL_TTS_VOICE_DESCRIPTION",
        "落ち着いた中性的な声で、近い距離になりすぎず、夜に合う低い音量感でゆっくり自然に読み上げてください。",
      );
    this.apiKey = options?.apiKey ?? envString("VITE_LOCAL_TTS_API_KEY", "not-needed");
    this.timeoutMs = options?.timeoutMs ?? envNumber("VITE_LOCAL_TTS_TIMEOUT_MS", 60000);
    this.seed = options?.seed ?? envNumber("VITE_LOCAL_TTS_SEED", 4107);
    this.fetchImpl = options?.fetchImpl ?? fetch;
    this.nowMs = options?.nowMs ?? (() => Date.now());
    this.createObjectUrl = options?.createObjectUrl ?? ((blob) => URL.createObjectURL(blob));
  }

  async synthesize(input: Parameters<TTSProvider["synthesize"]>[0]) {
    if (input.maxCostCents < 0) {
      throw new LocalTtsProviderError(
        "budget_guard",
        "Local TTS budget guard blocked request: maxCostCents is below zero",
        { retryable: false },
      );
    }

    assertLocalTtsAvailable(this.nowMs());
    const controller = new AbortController();
    const timeout = globalThis.setTimeout(() => controller.abort(), this.timeoutMs);

    const requestedSeconds = targetIrodoriSeconds(input.text, input.speed, input.phase);
    const voiceDescription = input.voiceDescription?.trim() || this.voiceDescription;

    try {
      const response = await this.fetchImpl(`${this.baseUrl}/audio/speech`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          voice: input.voiceId || this.voice,
          voice_description: voiceDescription,
          input: input.text,
          response_format: "wav",
          speed: input.speed,
          seconds: requestedSeconds,
          seed: this.seed,
        }),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        throw createLocalTtsHttpError("speech", response.status, detail.trim().slice(0, 160) || undefined);
      }

      const audioBytes = await response.arrayBuffer();
      const audioBlob = new Blob([audioBytes], {
        type: response.headers.get("Content-Type") ?? "audio/wav",
      });
      const audioUrl = this.createObjectUrl(audioBlob);
      const estimatedDurationSec = Math.min(
        requestedSeconds,
        estimateSpeechDuration(input.text, input.speed),
      );

      noteLocalTtsSuccess();

      return {
        audioUrl,
        audioBytes,
        estimatedDurationSec,
        actualCostCents: 0,
        provider: `${this.model}.openai-compatible-local`,
        cacheKey: `${this.model}:${input.voiceId || this.voice}:${hashText(voiceDescription)}:${this.seed}:${requestedSeconds}:${hashText(input.text)}`,
      };
    } catch (error) {
      const normalized = normalizeLocalTtsError(error, "speech", controller.signal.aborted);
      noteLocalTtsFailure(normalized, this.nowMs());
      throw normalized;
    } finally {
      globalThis.clearTimeout(timeout);
    }
  }
}
