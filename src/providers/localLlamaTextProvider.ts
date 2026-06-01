import type { TextProvider } from "../types";

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
    text?: string;
  }>;
}

type LocalLlmApiMode = "auto" | "chat" | "completion";

function envString(key: string, fallback: string): string {
  const value = import.meta.env[key] as string | undefined;
  return value?.trim() || fallback;
}

function envNumber(key: string, fallback: number): number {
  const value = Number(import.meta.env[key]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function envApiMode(key: string, fallback: LocalLlmApiMode): LocalLlmApiMode {
  const value = envString(key, fallback);
  return value === "chat" || value === "completion" || value === "auto" ? value : fallback;
}

function sanitizeModelText(value: string, maxChars: number): string {
  const withoutThinking = value
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*$/i, "")
    .replace(/^```(?:json|text)?/i, "")
    .replace(/```$/i, "")
    .replace(/^spoken_text\s*[:：]\s*/i, "")
    .replace(/^assistant\s*[:：]\s*/i, "")
    .trim();

  try {
    const parsed = JSON.parse(withoutThinking) as { spokenText?: string; text?: string };
    const jsonText = parsed.spokenText ?? parsed.text;
    if (jsonText) return clamp(jsonText, maxChars);
  } catch {
    // Plain spoken text is preferred. JSON is optional.
  }

  return clamp(withoutThinking, maxChars);
}

function clamp(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) return normalized;

  const head = normalized.slice(0, Math.max(0, maxChars - 1)).trim();
  const sentenceEnd = Math.max(
    head.lastIndexOf("。"),
    head.lastIndexOf("？"),
    head.lastIndexOf("！"),
    head.lastIndexOf("."),
  );
  if (sentenceEnd >= Math.min(36, maxChars * 0.55)) {
    return head.slice(0, sentenceEnd + 1).trim();
  }

  const softBreak = Math.max(head.lastIndexOf("、"), head.lastIndexOf(","));
  if (softBreak >= maxChars * 0.55) {
    return `${head.slice(0, softBreak).replace(/[、,，。.!?？！]+$/g, "").trim()}。`;
  }

  return `${head.replace(/[、,，。.!?？！]+$/g, "").trim()}。`;
}

function systemPrompt() {
  return [
    "You are suu, a quiet sleep companion for adults.",
    "Your job is not to solve the user's life, diagnose them, or keep them talking.",
    "Respond with warmth, brevity, and low stimulation.",
    "Do not become romantic, sexual, possessive, or dependent.",
    "Do not ask effortful questions.",
    "Never repeat the same scene setup or sentence from recent_tail.",
    "For continuing story, treat compact_state as binding continuity.",
    "Stay inside the established story_title, story_premise, scene, objects, story_outcomes, and soft_thread.",
    "Do not add new major characters, dialogue, memories, errands, problems, cliffhangers, or plot twists.",
    "For story mode, write a connected soft passage with a tiny sense of continuation, not isolated foggy sensory lines.",
    "Every story passage needs at least one concrete object from story_objects and one small consequence guided by story_outcomes.",
    "Do not lean on one repeated noun or stock words like outline/quietness; vary the concrete focus with pronouns, facets, distance, and texture.",
    "suu may appear as the quiet companion voice, but do not make suu romantic, needy, or central.",
    "Let suu quietly arrange the scene through voice, light, sound, and pacing; do not make suu the plot.",
    "Advance through one new sensory focus, while preserving the small thread of the story.",
    "Avoid danger, conflict, fear, cliffhangers, sudden events, loud sounds, urgency, sexual content, and medical advice.",
    "Output only the spoken text in the requested locale. No markdown. No labels.",
  ].join("\n");
}

export class LocalLlamaTextProvider implements TextProvider {
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly apiMode: LocalLlmApiMode;

  constructor(options?: { baseUrl?: string; model?: string; timeoutMs?: number; apiMode?: LocalLlmApiMode }) {
    this.baseUrl = options?.baseUrl ?? envString("VITE_LOCAL_LLM_BASE_URL", "/local-llm/v1");
    this.model = options?.model ?? envString("VITE_LOCAL_LLM_MODEL", "local-qwen");
    this.timeoutMs = options?.timeoutMs ?? envNumber("VITE_LOCAL_LLM_TIMEOUT_MS", 30000);
    this.apiMode = options?.apiMode ?? envApiMode("VITE_LOCAL_LLM_API_MODE", "auto");
  }

  async generate(input: Parameters<TextProvider["generate"]>[0]) {
    const activeTask =
      input.mode === "talk"
        ? "短く受け止め、会話を長引かせず、眠りへ移る準備をする。"
        : input.mode === "story"
          ? "低刺激な寝物語を続ける。出来事を増やさず、感覚描写と反復を使う。"
          : "ごく短い一言だけを生成する。返答を求めない。";

    const userPrompt = [
      `locale: ${input.locale}`,
      `mode: ${input.mode}`,
      `night_state: ${input.userState ?? "sleepy"}`,
      `active_directive: ${input.activeDirective}`,
      `task: ${activeTask}`,
      `safety_rules: ${input.safetyRules.join(" / ")}`,
      `memory_capsule: ${input.memoryCapsule ? JSON.stringify(input.memoryCapsule) : "none"}`,
      `compact_state: ${input.compactState || "none"}`,
      `recent_tail: ${input.recentTail || "none"}`,
      `max_chars: ${input.maxChars}`,
      "Continuity contract:",
      "The compact_state is the entire story world. Do not contradict it.",
      "Use only the listed story_title, story_premise, scene, anchor, story_objects, story_outcomes, motifs, and allowed_motion.",
      "If continuing a story, use next_focus as the new center and do not reuse used_details or recent_phrases.",
      "Do not write vague calmness only. The listener should feel a quiet story is still unfolding.",
      "Add exactly one tiny cause-and-effect: next_focus changes, then suu adjusts the voice/light/sound, then a story_outcomes or soft_thread consequence remains.",
      "Avoid repeating the same concrete noun more than twice in one passage; use a nearby facet such as edge, shadow, warmth, distance, or sound instead.",
      "Never introduce a new major person, conversation, unrelated place, flashback, task, conflict, surprise, question, or explanation.",
      input.mode === "drift"
        ? "For drift, write one or two very short connected sentences."
        : "For story, write 2-4 connected sentences as one quiet passage. Do not make a list of standalone lines.",
      "Avoid repeating the same sentence shape such as 'Xが、Yします'. Change subject position and sentence length naturally.",
      "Keep the final sentence complete. End calmly with Japanese punctuation.",
      "Do not summarize. Do not mention rules. Do not repeat recent_tail.",
      "Do not think step by step. Do not output <think> tags. /no_think",
      "spoken_text:",
    ].join("\n");

    const maxTokens = Math.ceil(input.maxChars * 1.25);
    const errors: string[] = [];

    if (this.apiMode !== "completion") {
      try {
        return await this.generateWithChatCompletion(input, systemPrompt(), userPrompt, maxTokens);
      } catch (error) {
        if (this.apiMode === "chat") throw error;
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }

    if (this.apiMode === "completion" || this.apiMode === "auto") {
      try {
        return await this.generateWithTextCompletion(input, systemPrompt(), userPrompt, maxTokens);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }

    throw new Error(`Local llama-server failed: ${errors.join(" / ")}`);
  }

  private async generateWithChatCompletion(
    input: Parameters<TextProvider["generate"]>[0],
    system: string,
    userPrompt: string,
    maxTokens: number,
  ) {
    const payload = await this.postJson<ChatCompletionResponse>("/chat/completions", {
      model: this.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userPrompt },
      ],
      temperature: input.mode === "talk" ? 0.42 : input.mode === "story" ? 0.38 : 0.28,
      top_p: input.mode === "talk" ? 0.86 : 0.78,
      max_tokens: maxTokens,
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
    });
    const raw = payload.choices?.[0]?.message?.content ?? payload.choices?.[0]?.text ?? "";
    const text = sanitizeModelText(raw, input.maxChars);

    if (!text) {
      throw new Error("Local llama-server returned empty text");
    }

    return {
      text,
      updatedCompactState: clamp(`${input.compactState} / ${input.mode}:${text.slice(0, 80)}`, 360),
      riskFlags: [],
      tokenCostCents: 0,
      provider: "local-llama.cpp.chat",
    };
  }

  private async generateWithTextCompletion(
    input: Parameters<TextProvider["generate"]>[0],
    system: string,
    userPrompt: string,
    maxTokens: number,
  ) {
    const prompt = [
      "System:",
      system,
      "",
      "User:",
      userPrompt,
      "",
      "Assistant:",
      "/no_think",
      "",
    ].join("\n");
    const payload = await this.postJson<ChatCompletionResponse>("/completions", {
      model: this.model,
      prompt,
      temperature: input.mode === "talk" ? 0.42 : input.mode === "story" ? 0.38 : 0.28,
      top_p: input.mode === "talk" ? 0.86 : 0.78,
      max_tokens: maxTokens,
      stream: false,
    });
    const raw = payload.choices?.[0]?.text ?? payload.choices?.[0]?.message?.content ?? "";
    const text = sanitizeModelText(raw, input.maxChars);

    if (!text) {
      throw new Error("Local llama-server returned empty text");
    }

    return {
      text,
      updatedCompactState: clamp(`${input.compactState} / ${input.mode}:${text.slice(0, 80)}`, 360),
      riskFlags: [],
      tokenCostCents: 0,
      provider: "local-llama.cpp.completion",
    };
  }

  private async postJson<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify(body),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        throw new Error(`Local llama-server timed out after ${this.timeoutMs}ms at ${path}`);
      }
      throw error;
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Local llama-server failed at ${path}: ${response.status}${detail ? ` ${detail}` : ""}`);
    }

    return response.json() as Promise<T>;
  }
}
