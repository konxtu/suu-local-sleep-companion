import type { TextProvider, TTSProvider } from "../types";
import { LocalLlamaTextProvider } from "./localLlamaTextProvider";
import { MockTextProvider } from "./mockTextProvider";
import { MockTTSProvider } from "./mockTTSProvider";
import { OpenAICompatibleTTSProvider } from "./openAICompatibleTTSProvider";

function envString(key: string, fallback: string): string {
  const value = import.meta.env[key] as string | undefined;
  return value?.trim() || fallback;
}

class LocalFirstTextProvider implements TextProvider {
  constructor(
    private readonly localProvider = new LocalLlamaTextProvider(),
    private readonly fallbackProvider = new MockTextProvider(),
  ) {}

  async generate(input: Parameters<TextProvider["generate"]>[0]) {
    try {
      return await this.localProvider.generate(input);
    } catch (error) {
      const fallback = await this.fallbackProvider.generate(input);
      return {
        ...fallback,
        provider: "mock-text.fallback",
        riskFlags: [
          ...fallback.riskFlags,
          error instanceof Error ? `local_llm_unavailable:${error.message}` : "local_llm_unavailable",
        ],
      };
    }
  }
}

export function createTextProvider(): TextProvider {
  const mode = envString("VITE_TEXT_PROVIDER", "local-first");
  if (mode === "mock") return new MockTextProvider();
  if (mode === "local") return new LocalLlamaTextProvider();
  return new LocalFirstTextProvider();
}

export function createTTSProvider(): TTSProvider & { failOnce?: () => void } {
  const mode = envString("VITE_TTS_PROVIDER", "local");
  if (mode === "mock") return new MockTTSProvider();
  return new OpenAICompatibleTTSProvider();
}
