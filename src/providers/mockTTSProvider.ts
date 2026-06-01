import type { TTSProvider, VoiceTier } from "../types";

const tierCosts: Record<VoiceTier, number> = {
  local: 0,
  sleep: 0.05,
  premium: 0.18,
  performance: 0.42,
};

export class MockTTSProvider implements TTSProvider {
  private shouldFailNext = false;

  failOnce() {
    this.shouldFailNext = true;
  }

  async synthesize(input: Parameters<TTSProvider["synthesize"]>[0]) {
    await new Promise((resolve) => window.setTimeout(resolve, 160));

    if (this.shouldFailNext || input.text.includes("[TTS_FAIL]")) {
      this.shouldFailNext = false;
      throw new Error("Mock TTS failure");
    }

    const tierCost = tierCosts[input.voiceTier];
    if (input.voiceTier !== "local" && tierCost - input.maxCostCents > 0.0001) {
      throw new Error("Mock TTS budget exceeded");
    }

    const estimatedDurationSec = Math.max(
      3,
      Math.ceil(input.text.length / 7 / Math.max(input.speed, 0.5)),
    );
    const actualCostCents = tierCost;
    const cacheKey = `${input.locale}:${input.voiceId}:${input.phase}:${input.text.slice(0, 32)}`;

    return {
      audioUrl: `mock-tts://${encodeURIComponent(cacheKey)}`,
      estimatedDurationSec,
      actualCostCents,
      provider: "mock-tts.sleep-router",
      cacheKey,
    };
  }
}
