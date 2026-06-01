import type { TextProvider, TTSProvider } from "../types";

export class HttpTextProvider implements TextProvider {
  constructor(private readonly endpoint = "/api/text/generate") {}

  async generate(input: Parameters<TextProvider["generate"]>[0]) {
    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });

    if (!response.ok) {
      throw new Error(`Text provider failed: ${response.status}`);
    }

    return response.json() as ReturnType<TextProvider["generate"]>;
  }
}

export class HttpTTSProvider implements TTSProvider {
  constructor(private readonly endpoint = "/api/tts/synthesize") {}

  async synthesize(input: Parameters<TTSProvider["synthesize"]>[0]) {
    if (input.maxCostCents <= 0 && input.voiceTier !== "local") {
      throw new Error("TTS budget exhausted before request");
    }

    const response = await fetch(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });

    if (!response.ok) {
      throw new Error(`TTS provider failed: ${response.status}`);
    }

    const payload = (await response.json()) as Awaited<ReturnType<TTSProvider["synthesize"]>>;
    if (payload.actualCostCents - input.maxCostCents > 0.0001 && input.voiceTier !== "local") {
      throw new Error("TTS provider exceeded the reserved budget");
    }
    return payload;
  }
}
