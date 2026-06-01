export type LocalLlmHealthLevel = "ready" | "warning" | "error";

export interface LocalLlmHealth {
  reachable: boolean;
  level: LocalLlmHealthLevel;
  statusText: string;
  checkedAt: string;
  modelCount?: number;
  apiMode?: "chat" | "completion";
}

function envString(key: string, fallback: string): string {
  const value = import.meta.env[key] as string | undefined;
  return value?.trim() || fallback;
}

function envApiMode(key: string, fallback: "auto" | "chat" | "completion") {
  const value = envString(key, fallback);
  return value === "chat" || value === "completion" || value === "auto" ? value : fallback;
}

async function postGenerationProbe(input: {
  baseUrl: string;
  mode: "chat" | "completion";
  model: string;
  signal: AbortSignal;
}) {
  const endpoint = input.mode === "chat" ? "/chat/completions" : "/completions";
  const body =
    input.mode === "chat"
      ? {
          model: input.model,
          messages: [{ role: "user", content: "Reply with one calm word." }],
          max_tokens: 1,
          temperature: 0,
          stream: false,
          chat_template_kwargs: { enable_thinking: false },
        }
      : {
          model: input.model,
          prompt: "Reply with one calm word.\n/no_think\n",
          max_tokens: 1,
          temperature: 0,
          stream: false,
        };

  const response = await fetch(`${input.baseUrl}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: input.signal,
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`${endpoint} failed: ${response.status}${detail ? ` ${detail}` : ""}`);
  }
}

export async function getLocalLlmHealth(): Promise<LocalLlmHealth> {
  const baseUrl = envString("VITE_LOCAL_LLM_BASE_URL", "/local-llm/v1");
  const model = envString("VITE_LOCAL_LLM_MODEL", "local-qwen");
  const apiMode = envApiMode("VITE_LOCAL_LLM_API_MODE", "auto");
  const checkedAt = new Date().toISOString();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 7000);

  try {
    const response = await fetch(`${baseUrl}/models`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        reachable: false,
        level: "error",
        statusText: `LLM health check failed: ${response.status}`,
        checkedAt,
      };
    }

    const payload = (await response.json()) as { data?: unknown[] };
    const modelCount = Array.isArray(payload.data) ? payload.data.length : undefined;
    const generationErrors: string[] = [];

    if (apiMode !== "completion") {
      try {
        await postGenerationProbe({ baseUrl, mode: "chat", model, signal: controller.signal });
        return {
          reachable: true,
          level: "ready",
          statusText: "ローカルLLM接続OK（chat）",
          checkedAt,
          modelCount,
          apiMode: "chat",
        };
      } catch (error) {
        if (apiMode === "chat") throw error;
        generationErrors.push(error instanceof Error ? error.message : String(error));
      }
    }

    if (apiMode === "completion" || apiMode === "auto") {
      try {
        await postGenerationProbe({ baseUrl, mode: "completion", model, signal: controller.signal });
        return {
          reachable: true,
          level: "ready",
          statusText: generationErrors.length
            ? "ローカルLLM接続OK（completion fallback）"
            : "ローカルLLM接続OK（completion）",
          checkedAt,
          modelCount,
          apiMode: "completion",
        };
      } catch (error) {
        generationErrors.push(error instanceof Error ? error.message : String(error));
      }
    }

    return {
      reachable: false,
      level: "error",
      statusText: `LLM生成APIに接続できません: ${generationErrors.join(" / ")}`,
      checkedAt,
      modelCount,
    };
  } catch (error) {
    return {
      reachable: false,
      level: error instanceof DOMException && error.name === "AbortError" ? "warning" : "error",
      statusText:
        error instanceof DOMException && error.name === "AbortError"
          ? "LLMの応答が遅いです。生成はmock fallbackに切り替わる可能性があります。"
          : error instanceof Error
            ? `LLM生成APIに接続できません: ${error.message}`
            : "LLMサーバーに接続できません。llama-serverの起動とport 8080を確認してください。",
      checkedAt,
    };
  } finally {
    window.clearTimeout(timeout);
  }
}
