import { Download, LockKeyhole, ShieldCheck, Trash2 } from "lucide-react";
import { FormEvent, useState } from "react";
import type { Locale, MemoryCapsuleRecord } from "../types";

interface MemoryCapsulePanelProps {
  saveDisabled: boolean;
  transcriptDeleteDisabled: boolean;
  cloudSyncEnabled: boolean;
  locale: Locale;
  record?: MemoryCapsuleRecord;
  onSave(input: { consentGranted: boolean; avoid: string[]; sleepyMotifs: string[] }): Promise<void>;
  onDeleteCapsule(): Promise<void>;
  onDeleteTranscript(): Promise<void>;
  onExport(): Promise<void>;
}

const copy = {
  ja: {
    localHeading: "端末内でsuuに覚えてほしいこと",
    cloudHeading: "クラウドでsuuに覚えてほしいこと",
    localCopy: "今夜の言葉、物語、Memory Capsuleはこの端末だけに残ります。",
    cloudCopy: "今夜の言葉と物語はこの端末だけに残ります。選んだMemory Capsuleだけをクラウドにも残せます。",
    avoid: "避けたいもの",
    motifs: "眠れるモチーフ",
    localConsent: "この内容だけを、この端末でsuuが覚えることに同意する",
    cloudConsent: "この内容だけを、クラウドでsuuが覚えることに同意する",
    savedLocal: "端末内保存",
    savedCloud: "クラウド保存済み",
    saving: "残しています",
    save: "suuに覚えてもらう",
    export: "手元に出す",
    deleteTranscript: "今夜の言葉を消す",
    deleteCapsule: "覚えたことを消す",
    deleteLocalCapsule: "端末の記憶を消す",
    savedPrefix: "suuが覚えた日時",
  },
  en: {
    localHeading: "What suu should remember on this device",
    cloudHeading: "What suu should remember in cloud memory",
    localCopy: "Tonight's words, story, and Memory Capsule stay only on this device.",
    cloudCopy: "Tonight's words and story stay only on this device. Only the Memory Capsule you choose can be saved to cloud memory.",
    avoid: "Avoid",
    motifs: "Sleep motifs",
    localConsent: "Let suu remember only this on this device",
    cloudConsent: "Let suu remember only this in cloud memory",
    savedLocal: "Saved on this device",
    savedCloud: "Saved to cloud memory",
    saving: "Keeping",
    save: "Let suu remember",
    export: "Export",
    deleteTranscript: "Erase tonight's words",
    deleteCapsule: "Erase memory",
    deleteLocalCapsule: "Erase local memory",
    savedPrefix: "Remembered",
  },
} satisfies Record<Locale, Record<string, string>>;

function splitList(value: string) {
  return value
    .split(/[,\n、]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function MemoryCapsulePanel({
  saveDisabled,
  transcriptDeleteDisabled,
  cloudSyncEnabled,
  locale,
  record,
  onSave,
  onDeleteCapsule,
  onDeleteTranscript,
  onExport,
}: MemoryCapsulePanelProps) {
  const [consentGranted, setConsentGranted] = useState(false);
  const [avoid, setAvoid] = useState(
    record?.capsule.avoid.join("、") ??
      (locale === "en" ? "scary scenes, sudden sounds" : "怖い展開、急な音"),
  );
  const [motifs, setMotifs] = useState(
    record?.capsule.sleepyMotifs.join("、") ??
      (locale === "en" ? "rain, low light" : "雨、低い灯り"),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isWorking, setIsWorking] = useState(false);
  const t = copy[locale];
  const consentLabel = cloudSyncEnabled ? t.cloudConsent : t.localConsent;
  const savedScope =
    record?.consentScope === "cloud_memory_capsule_only" ? t.savedCloud : t.savedLocal;
  const deleteCapsuleLabel =
    record?.consentScope === "cloud_memory_capsule_only"
      ? t.deleteLocalCapsule
      : t.deleteCapsule;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!consentGranted || saveDisabled) return;
    setIsSaving(true);
    try {
      await onSave({
        consentGranted,
        avoid: splitList(avoid),
        sleepyMotifs: splitList(motifs),
      });
      setConsentGranted(false);
    } finally {
      setIsSaving(false);
    }
  }

  async function runAction(action: () => Promise<void>) {
    setIsWorking(true);
    try {
      await action();
    } finally {
      setIsWorking(false);
    }
  }

  return (
    <section className="privacy-panel" aria-labelledby="privacy-heading">
      <div className="section-heading">
        <ShieldCheck size={18} aria-hidden="true" />
        <h2 id="privacy-heading">{cloudSyncEnabled ? t.cloudHeading : t.localHeading}</h2>
      </div>
      <p className="privacy-copy">
        {cloudSyncEnabled ? t.cloudCopy : t.localCopy}
      </p>

      <form className="memory-form" onSubmit={handleSubmit}>
        <label className="memory-field">
          <span>{t.avoid}</span>
          <input
            value={avoid}
            onChange={(event) => setAvoid(event.target.value)}
            disabled={saveDisabled}
            maxLength={80}
          />
        </label>
        <label className="memory-field">
          <span>{t.motifs}</span>
          <input
            value={motifs}
            onChange={(event) => setMotifs(event.target.value)}
            disabled={saveDisabled}
            maxLength={80}
          />
        </label>
        <label className="consent-row">
          <input
            type="checkbox"
            checked={consentGranted}
            onChange={(event) => setConsentGranted(event.target.checked)}
            disabled={saveDisabled}
          />
          <span>{consentLabel}</span>
        </label>
        <button className="secondary-action" type="submit" disabled={!consentGranted || saveDisabled || isSaving}>
          <LockKeyhole size={16} aria-hidden="true" />
          {isSaving ? t.saving : t.save}
        </button>
      </form>

      {record ? (
        <p className="capsule-note">
          {t.savedPrefix}: {savedScope} / {new Date(record.capsule.updatedAt).toLocaleString(locale === "ja" ? "ja-JP" : "en-US")}
        </p>
      ) : null}

      <div className="privacy-actions">
        <button type="button" onClick={() => void runAction(onExport)} disabled={isWorking}>
          <Download size={15} aria-hidden="true" />
          {t.export}
        </button>
        <button
          type="button"
          onClick={() => void runAction(onDeleteTranscript)}
          disabled={transcriptDeleteDisabled || isWorking}
        >
          <Trash2 size={15} aria-hidden="true" />
          {t.deleteTranscript}
        </button>
        <button
          type="button"
          onClick={() => void runAction(onDeleteCapsule)}
          disabled={!record || isWorking}
        >
          <Trash2 size={15} aria-hidden="true" />
          {deleteCapsuleLabel}
        </button>
      </div>
    </section>
  );
}
