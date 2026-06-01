export type LocalTtsHealthLevel = "ready" | "warning" | "error";
export type LocalTtsFailureKind =
  | "connection_refused"
  | "timeout_or_abort"
  | "http_error"
  | "not_ready"
  | "budget_guard"
  | "network_error"
  | "unknown";

export interface LocalTtsHealth {
  reachable: boolean;
  level: LocalTtsHealthLevel;
  statusText: string;
  checkedAt: string;
  ready?: boolean;
  status?: string;
  readinessIssues?: string[];
  loaded?: boolean;
  checkpoint?: string;
  lite?: {
    enabled?: boolean;
    patched?: boolean;
    config?: unknown;
  };
  referenceStatus?: string;
  requiresReference?: boolean;
  voiceDesign?: boolean;
  load?: {
    loading?: boolean;
    lastError?: { message?: string; type?: string };
    startupError?: { message?: string; type?: string };
  };
  startupLoadError?: { message?: string; type?: string };
  lastSynthesisError?: { message?: string; type?: string };
}

export interface LocalTtsFailure {
  kind: LocalTtsFailureKind;
  message: string;
  retryable: boolean;
  status?: number;
  failedAtMs: number;
  cooldownUntilMs?: number;
}

export interface LocalTtsAvailability {
  available: boolean;
  coolingDown: boolean;
  retryAtMs?: number;
  consecutiveFailures: number;
  lastFailure?: LocalTtsFailure;
}

export class LocalTtsProviderError extends Error {
  readonly kind: LocalTtsFailureKind;
  readonly retryable: boolean;
  readonly status?: number;

  constructor(kind: LocalTtsFailureKind, message: string, options?: { retryable?: boolean; status?: number }) {
    super(message);
    this.name = "LocalTtsProviderError";
    this.kind = kind;
    this.retryable = options?.retryable ?? kind !== "budget_guard";
    this.status = options?.status;
  }
}

const DEFAULT_COOLDOWN_MS = 8_000;
const DEFAULT_MAX_COOLDOWN_MS = 45_000;

let lastFailure: LocalTtsFailure | undefined;
let consecutiveFailures = 0;
let cooldownUntilMs = 0;

function envString(key: string, fallback: string): string {
  const value = (import.meta.env as Record<string, string | undefined> | undefined)?.[key];
  return value?.trim() || fallback;
}

function envNumber(key: string, fallback: number): number {
  const value = Number((import.meta.env as Record<string, string | undefined> | undefined)?.[key]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "";
}

function errorCause(error: unknown): unknown {
  return error instanceof Error && "cause" in error ? error.cause : undefined;
}

function errorCode(error: unknown): string | undefined {
  const direct = error as { code?: unknown };
  const cause = errorCause(error) as { code?: unknown } | undefined;
  const code = direct?.code ?? cause?.code;
  return typeof code === "string" ? code : undefined;
}

function connectionTarget(error: unknown): string {
  const cause = errorCause(error) as { address?: unknown; port?: unknown } | undefined;
  const address = typeof cause?.address === "string" ? cause.address : "127.0.0.1";
  const port = typeof cause?.port === "number" || typeof cause?.port === "string" ? String(cause.port) : "8880";
  return `${address}:${port}`;
}

function isAbortLike(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return errorName(error) === "AbortError" || message.includes("abort") || message.includes("timed out");
}

function isConnectionRefused(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return errorCode(error) === "ECONNREFUSED" || message.includes("econnrefused") || message.includes("connection refused");
}

function retryableHttpStatus(status: number) {
  return status === 408 || status === 429 || status >= 500;
}

function cooldownMsForFailure(kind: LocalTtsFailureKind, status: number | undefined, failureCount: number) {
  if (kind === "budget_guard") return 0;
  if (kind === "http_error" && status !== undefined && !retryableHttpStatus(status)) return 0;

  const baseMs = envNumber("VITE_LOCAL_TTS_COOLDOWN_MS", DEFAULT_COOLDOWN_MS);
  const maxMs = envNumber("VITE_LOCAL_TTS_MAX_COOLDOWN_MS", DEFAULT_MAX_COOLDOWN_MS);
  return Math.min(maxMs, baseMs * 2 ** Math.max(0, failureCount - 1));
}

function healthPayloadErrorMessage(error?: { message?: string; type?: string }) {
  if (!error) return undefined;
  return [error.type, error.message].filter(Boolean).join(": ");
}

export function createLocalTtsHttpError(context: "health" | "speech", status: number, detail?: string) {
  const label = status >= 500 ? "server error" : status === 429 ? "rate limited" : "request failed";
  const suffix = detail ? `: ${detail}` : "";
  return new LocalTtsProviderError(
    "http_error",
    `Local TTS ${context} HTTP ${status} (${label})${suffix}`,
    { retryable: retryableHttpStatus(status), status },
  );
}

export function normalizeLocalTtsError(error: unknown, context: "health" | "speech", timedOut = false) {
  if (error instanceof LocalTtsProviderError) return error;

  if (timedOut || isAbortLike(error)) {
    return new LocalTtsProviderError(
      "timeout_or_abort",
      `Local TTS ${context} timed out or was aborted: ${errorMessage(error)}`,
    );
  }

  if (isConnectionRefused(error)) {
    return new LocalTtsProviderError(
      "connection_refused",
      `Local TTS ${context} connection refused at ${connectionTarget(error)}. Is the local TTS server running?`,
    );
  }

  if (error instanceof TypeError) {
    return new LocalTtsProviderError(
      "network_error",
      `Local TTS ${context} network error: ${error.message}`,
    );
  }

  return new LocalTtsProviderError("unknown", `Local TTS ${context} failed: ${errorMessage(error)}`);
}

export function resetLocalTtsAvailability() {
  lastFailure = undefined;
  consecutiveFailures = 0;
  cooldownUntilMs = 0;
}

export function noteLocalTtsSuccess() {
  resetLocalTtsAvailability();
}

export function noteLocalTtsFailure(error: unknown, nowMs = Date.now()): LocalTtsFailure {
  const normalized = normalizeLocalTtsError(error, "speech");
  consecutiveFailures = normalized.retryable ? consecutiveFailures + 1 : 0;

  const cooldownMs = cooldownMsForFailure(normalized.kind, normalized.status, consecutiveFailures);
  cooldownUntilMs = cooldownMs > 0 ? nowMs + cooldownMs : 0;
  lastFailure = {
    kind: normalized.kind,
    message: normalized.message,
    retryable: normalized.retryable,
    status: normalized.status,
    failedAtMs: nowMs,
    cooldownUntilMs: cooldownUntilMs || undefined,
  };

  return lastFailure;
}

export function getLocalTtsAvailability(nowMs = Date.now()): LocalTtsAvailability {
  const coolingDown = cooldownUntilMs > nowMs;
  return {
    available: !coolingDown,
    coolingDown,
    retryAtMs: coolingDown ? cooldownUntilMs : undefined,
    consecutiveFailures,
    lastFailure,
  };
}

export function assertLocalTtsAvailable(nowMs = Date.now()) {
  const availability = getLocalTtsAvailability(nowMs);
  if (!availability.coolingDown || !availability.lastFailure || availability.retryAtMs === undefined) return;

  const retryInMs = Math.max(0, availability.retryAtMs - nowMs);
  throw new LocalTtsProviderError(
    availability.lastFailure.kind,
    `Local TTS is cooling down for ${Math.ceil(retryInMs / 1000)}s after ${availability.lastFailure.message}`,
    { retryable: true, status: availability.lastFailure.status },
  );
}

function statusFromPayload(payload: Partial<LocalTtsHealth>): Pick<LocalTtsHealth, "level" | "statusText"> {
  const loadError =
    healthPayloadErrorMessage(payload.load?.lastError) ??
    healthPayloadErrorMessage(payload.startupLoadError) ??
    healthPayloadErrorMessage(payload.load?.startupError);

  if (payload.status === "load_failed" || loadError) {
    return {
      level: "error",
      statusText: `TTSモデルの読み込みに失敗しています${loadError ? `: ${loadError}` : "。"}`,
    };
  }

  if (payload.loaded === false || payload.ready === false) {
    if (payload.status === "loading" || payload.load?.loading) {
      return {
        level: "warning",
        statusText: "TTSモデルを読み込み中です。声の生成は準備完了まで待機します。",
      };
    }

    if (payload.readinessIssues?.includes("not_loaded") || payload.status === "not_loaded") {
      return {
        level: "warning",
        statusText: "TTSサーバーは起動済みですが、モデルはまだ未ロードです。",
      };
    }
  }

  if (payload.voiceDesign && !payload.lite?.enabled) {
    return {
      level: "warning",
      statusText: "VoiceDesign fallbackです。同じ声の検証にはbase v2 + 参照声が必要です。",
    };
  }

  if (payload.referenceStatus === "caption_conditioned" && payload.ready === true) {
    return {
      level: "ready",
      statusText: payload.lite?.enabled
        ? "Irodori Liteの声説明が有効です"
        : "声説明による生成が有効です",
    };
  }

  if (payload.referenceStatus === "ref_wav" || payload.referenceStatus === "ref_latent") {
    if (payload.ready === undefined && payload.loaded === undefined) {
      return {
        level: "warning",
        statusText: "参照声はありますが、TTS runtimeの起動状態をhealthから確認できません。",
      };
    }

    return {
      level: "ready",
      statusText: payload.referenceStatus === "ref_latent" ? "参照latent固定済み" : "参照声固定済み",
    };
  }

  if (payload.referenceStatus?.startsWith("invalid_")) {
    return {
      level: "error",
      statusText: "参照音声のパスが無効です。local/reference-voices/suu_reference.wav を確認してください。",
    };
  }

  if (payload.referenceStatus === "missing_required_reference" || payload.requiresReference) {
    return {
      level: "error",
      statusText: "参照音声が未設定です。声は固定できません。",
    };
  }

  return {
    level: "warning",
    statusText: "TTS参照状態を確認できません。",
  };
}

function healthBlocksSpeech(status: Pick<LocalTtsHealth, "level" | "statusText">, payload: Partial<LocalTtsHealth>) {
  if (payload.loaded === false || payload.ready === false) return true;
  if (status.level === "error") return true;
  return false;
}

function healthProvesSpeechReady(status: Pick<LocalTtsHealth, "level" | "statusText">, payload: Partial<LocalTtsHealth>) {
  if (healthBlocksSpeech(status, payload)) return false;
  if (payload.ready === true && payload.loaded === true) return true;
  return status.level === "ready" && payload.ready === true && payload.loaded !== false;
}

function readinessFailureFromStatus(
  status: Pick<LocalTtsHealth, "level" | "statusText">,
  payload: Partial<LocalTtsHealth>,
) {
  const retryable =
    status.level === "warning" ||
    payload.status === "loading" ||
    payload.status === "not_loaded" ||
    payload.loaded === false;

  return new LocalTtsProviderError(
    "not_ready",
    `Local TTS health is not ready: ${status.statusText}`,
    { retryable },
  );
}

export async function getLocalTtsHealth(): Promise<LocalTtsHealth> {
  const baseUrl = envString("VITE_LOCAL_TTS_BASE_URL", "/local-tts/v1");
  const checkedAt = new Date().toISOString();

  try {
    const response = await fetch(`${baseUrl}/health`, { headers: { Accept: "application/json" } });
    if (!response.ok) {
      const error = createLocalTtsHttpError("health", response.status);
      noteLocalTtsFailure(error);
      return {
        reachable: false,
        level: "error",
        statusText: error.message,
        checkedAt,
      };
    }

    const payload = (await response.json()) as Partial<LocalTtsHealth>;
    const status = statusFromPayload(payload);
    if (healthProvesSpeechReady(status, payload)) {
      noteLocalTtsSuccess();
    } else if (healthBlocksSpeech(status, payload)) {
      noteLocalTtsFailure(readinessFailureFromStatus(status, payload));
    }
    return {
      ...payload,
      ...status,
      reachable: true,
      checkedAt,
    };
  } catch (error) {
    const normalized = normalizeLocalTtsError(error, "health");
    noteLocalTtsFailure(normalized);
    return {
      reachable: false,
      level: "error",
      statusText: normalized.message,
      checkedAt,
    };
  }
}
