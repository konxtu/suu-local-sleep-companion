import type {
  AudioQueueItem,
  Locale,
  SessionPhase,
  TTSProvider,
  UsageLedger,
  VoiceTier,
} from "../types";

interface SpeechBuildInput {
  text: string;
  phase: SessionPhase;
  locale: Locale;
  voiceTier: VoiceTier;
  voiceId: string;
  voiceDescription: string;
  speed: number;
  maxCostCents: number;
  sessionId: string;
  ttsProvider: TTSProvider;
  usageLedger: UsageLedger;
  onCostFinalized?: (actualCostCents: number) => void;
}

export async function buildSpeechItem({
  text,
  phase,
  locale,
  voiceTier,
  voiceId,
  voiceDescription,
  speed,
  maxCostCents,
  sessionId,
  ttsProvider,
  usageLedger,
  onCostFinalized,
}: SpeechBuildInput): Promise<AudioQueueItem> {
  if (maxCostCents <= 0 && voiceTier !== "local") {
    const durationSec = estimateSpeechDuration(text, speed);
    await usageLedger.record({
      sessionId,
      kind: "tts_fallback",
      phase,
      provider: "budget-guard",
      estimatedCostCents: 0,
      actualCostCents: 0,
      durationSec,
      metadata: { reason: "TTS budget guard blocked request: tts_budget_exhausted" },
    });
    onCostFinalized?.(0);
    return silence(Math.min(durationSec, phase === "talk" ? 8 : 12), phase);
  }

  try {
    const result = await ttsProvider.synthesize({
      text,
      locale,
      voiceTier,
      voiceId,
      voiceDescription,
      speed,
      phase,
      maxCostCents,
    });

    if (result.actualCostCents - maxCostCents > 0.0001 && voiceTier !== "local") {
      throw new Error("TTS budget guard blocked request: provider exceeded the reserved budget");
    }

    await usageLedger.record({
      sessionId,
      kind: "tts_synthesized",
      phase,
      provider: result.provider,
      estimatedCostCents: result.actualCostCents,
      actualCostCents: result.actualCostCents,
      durationSec: result.estimatedDurationSec,
      metadata: { cacheKey: result.cacheKey },
    });
    onCostFinalized?.(result.actualCostCents);

    return {
      type: "speech",
      text,
      audioUrl: result.audioUrl ?? "browser-speech://fallback",
      audioBytes: result.audioBytes,
      durationSec: result.estimatedDurationSec,
      phase,
    };
  } catch (error) {
    const durationSec = estimateSpeechDuration(text, speed);
    const browserVoiceFallback = import.meta.env.VITE_TTS_BROWSER_FALLBACK === "1";
    await usageLedger.record({
      sessionId,
      kind: "tts_fallback",
      phase,
      provider: browserVoiceFallback ? "browser-speech" : "silent-fallback",
      estimatedCostCents: 0,
      actualCostCents: 0,
      durationSec,
      metadata: {
        reason: error instanceof Error ? error.message : "unknown_tts_error",
      },
    });
    onCostFinalized?.(0);

    if (!browserVoiceFallback) {
      return silence(Math.min(durationSec, phase === "talk" ? 8 : 12), phase);
    }

    return {
      type: "speech",
      text,
      audioUrl: "browser-speech://fallback",
      durationSec,
      phase,
    };
  }
}

export function estimateSpeechDuration(text: string, speed = 0.86): number {
  return Math.max(3, Math.ceil(text.length / 7 / Math.max(speed, 0.5)));
}

export function silence(durationSec: number, phase: SessionPhase): AudioQueueItem {
  return { type: "silence", durationSec, phase };
}

export function ambient(
  durationSec: number,
  phase: SessionPhase,
  loop = false,
  audioUrl = "ambient://warm-brown-noise",
): AudioQueueItem {
  return { type: "ambient", audioUrl, durationSec, loop, phase };
}

export function releaseAudioQueueItem(item: AudioQueueItem) {
  if ((item.type === "speech" || item.type === "ambient") && item.audioUrl.startsWith("blob:")) {
    try {
      URL.revokeObjectURL(item.audioUrl);
    } catch {
      // Revocation is best-effort; stale Blob URLs should not break playback cleanup.
    }
  }
}

export function releaseAudioQueueItems(items: AudioQueueItem[]) {
  for (const item of items) {
    releaseAudioQueueItem(item);
  }
}

export function insertLocalSilences(
  items: AudioQueueItem[],
  silencePatternSec: Partial<Record<SessionPhase, number[]>>,
): AudioQueueItem[] {
  const counters: Partial<Record<SessionPhase, number>> = {};

  return items.flatMap((item, index) => {
    if (item.type !== "speech" || index === items.length - 1) return [item];
    const pattern = silencePatternSec[item.phase];
    if (!pattern?.length) return [item];

    const phaseIndex = counters[item.phase] ?? 0;
    counters[item.phase] = phaseIndex + 1;

    return [item, silence(pattern[Math.min(phaseIndex, pattern.length - 1)], item.phase)];
  });
}

export function calculateSpeechDensity(queue: AudioQueueItem[]) {
  const byPhase = new Map<SessionPhase, { speech: number; total: number }>();

  for (const item of queue) {
    const current = byPhase.get(item.phase) ?? { speech: 0, total: 0 };
    current.total += item.durationSec;
    if (item.type === "speech") current.speech += item.durationSec;
    byPhase.set(item.phase, current);
  }

  return Array.from(byPhase.entries()).map(([phase, value]) => ({
    phase,
    speechSec: value.speech,
    totalSec: value.total,
    density: value.total > 0 ? value.speech / value.total : 0,
  }));
}

export function buildTaperSilencePattern(): Partial<Record<SessionPhase, number[]>> {
  return {
    onset: [6, 8],
    taper: [12, 18, 26],
    drift: [34, 55],
  };
}
