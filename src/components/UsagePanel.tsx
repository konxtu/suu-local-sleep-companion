import { AlertTriangle, Database, SkipForward } from "lucide-react";
import type { AudioQueueItem, UsageSummary } from "../types";

type RuntimeHealth = {
  reachable: boolean;
  level: "ready" | "warning" | "error";
  statusText: string;
  checkedAt: string;
  modelCount?: number;
  apiMode?: "chat" | "completion";
  loaded?: boolean;
  checkpoint?: string;
  referenceStatus?: string;
  requiresReference?: boolean;
  voiceDesign?: boolean;
};

interface UsagePanelProps {
  summary: UsageSummary;
  queue: AudioQueueItem[];
  ttsHealth?: RuntimeHealth;
  llmHealth?: RuntimeHealth;
  onPrepareMore: () => void;
  prepareMoreDisabled: boolean;
  onArmTtsFailure: () => void;
  ttsFailureArmed: boolean;
}

function checkedAtLabel(checkedAt?: string) {
  if (!checkedAt) return "not checked yet";
  const time = new Date(checkedAt);
  if (Number.isNaN(time.getTime())) return checkedAt;
  return time.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function runtimeStatus(kind: "TTS" | "LLM", health?: RuntimeHealth) {
  if (!health) {
    return {
      level: "warning" as const,
      state: "Waiting for first probe",
      detail: `${kind} health has not returned yet. Open Dev check again after the app finishes its initial probe.`,
      meta: "checked: not yet",
    };
  }

  const checked = `checked: ${checkedAtLabel(health.checkedAt)}`;

  if (health.level === "ready") {
    const extra =
      kind === "TTS"
        ? [
            health.referenceStatus ? `reference: ${health.referenceStatus}` : undefined,
            health.loaded === false ? "model loading" : undefined,
          ]
        : [
            health.apiMode ? `api: ${health.apiMode}` : undefined,
            Number.isFinite(health.modelCount) ? `models: ${health.modelCount}` : undefined,
          ];

    return {
      level: health.level,
      state: "Ready / recovered",
      detail: `Recovered and ready. ${health.statusText}`,
      meta: [checked, ...extra.filter(Boolean)].join(" | "),
    };
  }

  if (!health.reachable) {
    return {
      level: health.level,
      state: "Unavailable",
      detail:
        kind === "TTS"
          ? "Local TTS is not reachable. A Vite proxy ECONNREFUSED message means nothing is listening behind /local-tts/v1 yet, or the server is still booting. Start npm run tts:irodori, then reload or start a new session to confirm recovery."
          : "Local LLM is not reachable. A Vite proxy ECONNREFUSED message means nothing is listening behind /local-llm/v1 yet, or the model server is still booting. Start the local LLM server, then reload or start a new session to confirm recovery.",
      meta: `${checked} | provider said: ${health.statusText}`,
    };
  }

  if (health.level === "warning") {
    return {
      level: health.level,
      state: "Temporarily unavailable",
      detail:
        kind === "TTS"
          ? `${health.statusText} The server responded, but voice readiness is not complete yet. Wait for startup or fix the reference voice, then reload or start a new session.`
          : `${health.statusText} The server responded, but generation may fall back while the model is slow or warming up. Reload or start a new session after it settles.`,
      meta: checked,
    };
  }

  return {
    level: health.level,
    state: "Reachable with setup error",
    detail:
      kind === "TTS"
        ? `${health.statusText} The TTS process is up, but voice setup is blocking stable local speech.`
        : `${health.statusText} The LLM process is up, but the generation probe failed.`,
    meta: checked,
  };
}

export function UsagePanel({
  summary,
  queue,
  ttsHealth,
  llmHealth,
  onPrepareMore,
  prepareMoreDisabled,
  onArmTtsFailure,
  ttsFailureArmed,
}: UsagePanelProps) {
  if (!import.meta.env.DEV || import.meta.env.VITE_SHOW_SLEEP_DEBUG !== "1") {
    return null;
  }

  const speechCount = queue.filter((item) => item.type === "speech").length;
  const silenceCount = queue.filter((item) => item.type === "silence").length;
  const ambientCount = queue.filter((item) => item.type === "ambient").length;
  const runtimeHealth = [
    { label: "TTS", ...runtimeStatus("TTS", ttsHealth) },
    { label: "LLM", ...runtimeStatus("LLM", llmHealth) },
  ];

  return (
    <details className="debug-disclosure">
      <summary>Dev check</summary>
      <button
        className="text-action"
        type="button"
        onClick={onPrepareMore}
        disabled={prepareMoreDisabled}
      >
        <SkipForward size={17} aria-hidden="true" />
        DEV: generate next
      </button>
      <button
        className={`text-action ${ttsFailureArmed ? "is-armed" : ""}`}
        type="button"
        onClick={onArmTtsFailure}
        title="next TTS fallback"
        aria-label="next TTS fallback"
      >
        <AlertTriangle size={17} aria-hidden="true" />
        Fail next TTS
      </button>
      <section className="usage-panel" aria-labelledby="usage-heading">
        <div className="section-heading">
          <Database size={18} aria-hidden="true" />
          <h2 id="usage-heading">利用の記録</h2>
        </div>
        <div className="runtime-health" aria-label="local runtime health">
          {runtimeHealth.map((item) => (
            <article className={`runtime-health-card is-${item.level}`} key={item.label} role="status">
              <div>
                <span>{item.label}</span>
                <strong>{item.state}</strong>
              </div>
              <p>{item.detail}</p>
              <small>{item.meta}</small>
            </article>
          ))}
        </div>
        <div className="cost-line">
          <span>請求</span>
          <strong>0円</strong>
        </div>
        <p className="quiet-note">mock endpoint / 追加課金なし</p>
        <div className="usage-grid">
          <span>生成</span>
          <strong>{summary.textEvents}</strong>
          <span>音声</span>
          <strong>{summary.ttsEvents}</strong>
          <span>fallback</span>
          <strong>{summary.fallbackEvents}</strong>
          <span>再生</span>
          <strong>{summary.playbackEvents}</strong>
        </div>
        <div className="queue-counts" aria-label="queue counts">
          <span>{speechCount} 声</span>
          <span>{silenceCount} 無音</span>
          <span>{ambientCount} 環境音</span>
        </div>
        <p className="quiet-note">
          内部見積: {summary.actualCostCents.toFixed(2)} cents
        </p>
      </section>
    </details>
  );
}
