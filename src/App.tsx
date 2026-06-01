import { BookOpen, Ear, EarOff, MessageCircle, MoonStar, Send, Settings2, Waves } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { MemoryCapsulePanel } from "./components/MemoryCapsulePanel";
import { UsagePanel } from "./components/UsagePanel";
import { useSleepSession } from "./hooks/useSleepSession";
import type { AppMode, Locale, Preferences, UserNightState } from "./types";

const modes: Array<{
  id: AppMode;
  Icon: typeof MessageCircle;
}> = [
  { id: "talk", Icon: MessageCircle },
  { id: "story", Icon: BookOpen },
  { id: "ambient", Icon: Waves },
];

const nightStates: UserNightState[] = ["tired", "lonely", "ruminating", "sleepy"];
const sessionLengths: Preferences["preferredSessionLength"][] = ["45m", "90m", "morning"];
const locales: Locale[] = ["ja", "en"];

const copy = {
  ja: {
    title: ["今夜は", "suuがそばに"],
    entryNote: "一言だけ選べば、suuが声の量、間、終わり方を今夜に合わせます。",
    intentLabel: "suuに伝える今夜の感じ",
    quietSettings: "suuに少しだけ伝える",
    quietSettingsNote: "長さと言語は目安です。suuが眠気に合わせて静かに整えます。",
    modes: {
      talk: ["suuに少し話す", "受け止めたあと自然に物語へ"],
      story: ["suuに物語を頼む", "静かな声で朝に向けて細く"],
      ambient: ["suuにそばにいてもらう", "低い音と少ない言葉だけ"],
    },
    nightStates: {
      tired: "疲れている",
      lonely: "さみしい",
      ruminating: "考えすぎ",
      sleepy: "眠い",
    },
    sessionLengths: {
      "45m": "短く落ち着く",
      "90m": "ゆっくり眠る",
      morning: "朝まで",
    },
    languageLabel: "声の言語",
    voiceStyleLabel: "声の雰囲気",
    voiceStylePlaceholder: "例: 落ち着いた中性的な声で、夜に合う低い音量感",
    voiceStyleNote: "保存すると次の声生成から参照します。",
    voiceStyleSave: "保存",
    voiceStyleSaved: "保存しました",
    state: {
      Idle: "入口",
      Preflight: "suu準備中",
      OpeningTalk: "suuと少し話す",
      StoryOnset: "suuが物語へ",
      Taper: "suuが声を減らす",
      Drift: "suuが見守る",
      Ending: "そっと終わりへ",
      MorningSummary: "おやすみ",
    },
    companionStatus: "suuにまかせています",
    agent: "suu",
    agentStable: "眠気に合わせて、声と間を整えます。",
    preparing: "suuが今夜の声を用意しています。",
    buffering: "suuが続きを整えています。このまま横になっていて大丈夫。",
    startLine: "suuは、ここにいます。",
    onsetLine: "suuが静かな物語を続けています。",
    taperLine: "suuが声を少しずつ小さくしています。",
    driftLine: "suuはそばで、短い声だけを残しています。",
    ambientLine: "suuが低い環境音でそばにいます。",
    silenceLine: "suuはここにいます。返事はしなくて大丈夫。",
    closingLine: "今夜のsuuは、そっと終わりに向かっています。",
    closedLine: "今夜のsuuは、静かに消えました。",
    listen: "suuに続けてもらう",
    quiet: "声をひかえめに",
    end: "そっと終えてもらう",
    callAgain: "またsuuを呼ぶ",
    talkLabel: "返事はいらないけれど、置きたいことがあれば",
    talkPlaceholder: "ひとことだけ置く",
    autoStory: "suuが自然に物語へ戻します。",
    connectingStory: "返事しなくて大丈夫。suuが物語へ戻しています。",
    send: "置いておく",
    toStory: "suuに物語を頼む",
    localRecord: "今夜の記憶",
    noRecord: "まだ残っている言葉はありません。",
    memoryControls: "覚えておくこと",
  },
  en: {
    title: ["Let suu", "hold tonight"],
    entryNote: "Choose one small feeling. suu keeps the voice, pauses, and ending gentle for tonight.",
    intentLabel: "What should tonight feel like?",
    quietSettings: "Set a softer path",
    quietSettingsNote: "Length and language are only a guide. suu keeps the night slow and quiet.",
    modes: {
      talk: ["Leave one small thing", "suu receives it, then lets a story soften"],
      story: ["Begin a quiet story", "A low voice thins toward sleep"],
      ambient: ["Keep only low sound", "Near silence with rare words"],
    },
    nightStates: {
      tired: "Tired",
      lonely: "Lonely",
      ruminating: "Thinking too much",
      sleepy: "Just sleepy",
    },
    sessionLengths: {
      "45m": "Short settling",
      "90m": "Slow drift",
      morning: "Until morning",
    },
    languageLabel: "Voice language",
    voiceStyleLabel: "Voice feel",
    voiceStylePlaceholder: "Example: a calm, low, and neutral bedtime voice",
    voiceStyleNote: "Saved voice text is referenced by the next local TTS request.",
    voiceStyleSave: "Save",
    voiceStyleSaved: "Saved",
    state: {
      Idle: "Tonight",
      Preflight: "suu settling",
      OpeningTalk: "Soft check-in",
      StoryOnset: "Story lowering",
      Taper: "Voice thinning",
      Drift: "Quiet drift",
      Ending: "Soft ending",
      MorningSummary: "Good night",
    },
    companionStatus: "suu is keeping the night quiet",
    agent: "suu",
    agentStable: "Keeps the voice low and the pauses wide.",
    preparing: "suu is lowering tonight's voice.",
    buffering: "suu is softening the next part. You can stay still.",
    startLine: "suu is quiet here.",
    onsetLine: "A quiet story is still moving slowly.",
    taperLine: "The voice is getting smaller.",
    driftLine: "Only a few soft words remain.",
    ambientLine: "Low sound stays in the room.",
    silenceLine: "No reply is needed now.",
    closingLine: "Tonight's suu is softly coming to an end.",
    closedLine: "Tonight's suu has quietly faded.",
    listen: "Keep the voice going",
    quiet: "Make it quieter",
    end: "Let suu end softly",
    callAgain: "Call suu again",
    talkLabel: "If one thought is still here, leave it softly",
    talkPlaceholder: "One quiet line",
    autoStory: "suu will let this become story again.",
    connectingStory: "No reply needed. The story is getting quiet again.",
    send: "Leave it",
    toStory: "Begin story",
    localRecord: "Tonight's memory",
    noRecord: "No words are resting here yet.",
    memoryControls: "What suu remembers",
  },
} satisfies Record<Locale, Record<string, unknown>>;

function stateText(state: string, locale: Locale) {
  const labels = copy[locale].state as Record<string, string>;
  return labels[state] ?? state;
}

function transcriptSpeaker(role: string, locale: Locale) {
  if (role === "user") return locale === "ja" ? "あなた" : "You";
  if (role === "system") return locale === "ja" ? "メモ" : "Note";
  return "";
}

function currentLine(
  item: ReturnType<typeof useSleepSession>["audio"]["snapshot"]["currentItem"],
  locale: Locale,
  state: ReturnType<typeof useSleepSession>["model"]["machineState"],
) {
  const labels = copy[locale];
  if (state === "Ending") return labels.closingLine as string;
  if (state === "MorningSummary") return labels.closedLine as string;
  if (!item) return labels.startLine as string;
  if (item.type === "speech" && item.phase === "talk") return item.text;
  if (item.type === "speech" && item.phase === "onset") return labels.onsetLine as string;
  if (item.type === "speech" && item.phase === "taper") return labels.taperLine as string;
  if (item.type === "speech" && item.phase === "drift") return labels.driftLine as string;
  if (item.type === "ambient") return labels.ambientLine as string;
  return labels.silenceLine as string;
}

export default function App() {
  const {
    model,
    preferences,
    queue,
    audio,
    startSession,
    submitTalk,
    moveToStory,
    prepareMore,
    endSession,
    resetToIdle,
    selectNightState,
    selectSessionLength,
    selectLocale,
    selectVoiceDescription,
    saveMemoryCapsule,
    deleteMemoryCapsule,
    deleteCurrentTranscript,
    exportLocalData,
    memoryCloudEnabled,
    armTtsFailure,
  } = useSleepSession();

  const [talkText, setTalkText] = useState("");
  const [voiceDraft, setVoiceDraft] = useState(preferences.voiceDescription);
  const [voiceSaved, setVoiceSaved] = useState(false);
  const isSessionActive = model.machineState !== "Idle";
  const isSessionClosing = model.machineState === "Ending";
  const isSessionClosed = model.machineState === "MorningSummary";
  const canCompanionContinue = isSessionActive && model.machineState !== "Ending" && !isSessionClosed;
  const currentItem = audio.snapshot.currentItem;
  const turnsRemaining = Math.max(0, preferences.conversationLimitTurns - model.turns);
  const showDeveloperControls = import.meta.env.DEV && import.meta.env.VITE_SHOW_SLEEP_DEBUG === "1";
  const t = copy[preferences.locale] as typeof copy.ja;
  const modeLabels = t.modes as Record<AppMode, string[]>;
  const nightStateLabels = t.nightStates as Record<UserNightState, string>;
  const sessionLengthLabels = t.sessionLengths as Record<Preferences["preferredSessionLength"], string>;
  const canDeleteCurrentTranscript =
    Boolean(model.sessionId) &&
    (model.machineState === "Ending" || model.machineState === "MorningSummary") &&
    !model.isBusy;

  const transcriptPreview = useMemo(() => {
    return model.transcript?.entries ?? [];
  }, [model.transcript?.entries]);

  async function handleTalkSubmit(event: FormEvent) {
    event.preventDefault();
    const value = talkText.trim();
    if (!value) return;
    setTalkText("");
    await submitTalk(value);
  }

  async function handleVoiceSave() {
    await selectVoiceDescription(voiceDraft);
    setVoiceSaved(true);
  }

  useEffect(() => {
    setVoiceDraft(preferences.voiceDescription);
  }, [preferences.voiceDescription]);

  useEffect(() => {
    if (!voiceSaved) return;
    const timer = window.setTimeout(() => setVoiceSaved(false), 1800);
    return () => window.clearTimeout(timer);
  }, [voiceSaved]);

  return (
    <main className={`app-shell ${isSessionActive ? "is-session-active" : ""}`}>
      <section className="hero-panel" aria-labelledby="main-title">
        <div className="brand-mark" aria-hidden="true">
          <span />
        </div>
        <p className="brand-kicker">suu</p>
        <h1 id="main-title">
          {t.title.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </h1>
        <p className="entry-note">{t.entryNote}</p>

        <div className="mode-grid" aria-label="mode">
          {modes.map(({ id, Icon }) => (
            <button
              className={`mode-button ${model.mode === id && isSessionActive ? "is-selected" : ""}`}
              key={id}
              type="button"
              onClick={() => void startSession(id, model.nightState)}
              disabled={model.isBusy}
            >
              <Icon size={20} aria-hidden="true" />
              <span>
                <strong>{modeLabels[id][0]}</strong>
                <small>{modeLabels[id][1]}</small>
              </span>
            </button>
          ))}
        </div>

        <div className="intent-panel">
          <p>{t.intentLabel}</p>
          <div className="night-state-control" aria-label="night state">
            {nightStates.map((state) => (
              <button
                key={state}
                type="button"
                className={model.nightState === state ? "is-selected" : ""}
                onClick={() => void selectNightState(state)}
                disabled={model.isBusy}
              >
                {nightStateLabels[state]}
              </button>
            ))}
          </div>
        </div>

        <details className="quiet-settings">
          <summary>
            <Settings2 size={15} aria-hidden="true" />
            {t.quietSettings}
          </summary>
          <p className="quiet-settings-note">{t.quietSettingsNote}</p>
          <div className="session-length-control" aria-label="sleep pacing">
            {sessionLengths.map((length) => (
              <button
                key={length}
                type="button"
                className={preferences.preferredSessionLength === length ? "is-selected" : ""}
                onClick={() => void selectSessionLength(length)}
                disabled={model.isBusy || isSessionActive}
              >
                {sessionLengthLabels[length]}
              </button>
            ))}
          </div>

          <p className="setting-label">{t.languageLabel}</p>
          <div className="locale-control" aria-label="voice language">
            {locales.map((locale) => (
              <button
                key={locale}
                type="button"
                className={preferences.locale === locale ? "is-selected" : ""}
                onClick={() => void selectLocale(locale)}
                disabled={model.isBusy || isSessionActive}
              >
                {locale === "ja" ? "日本語" : "English"}
              </button>
            ))}
          </div>

          <p className="setting-label">{t.voiceStyleLabel}</p>
          <textarea
            className="voice-style-input"
            value={voiceDraft}
            onChange={(event) => {
              setVoiceDraft(event.target.value);
              setVoiceSaved(false);
            }}
            placeholder={t.voiceStylePlaceholder}
            maxLength={320}
            disabled={model.isBusy || isSessionActive}
            aria-label={t.voiceStyleLabel}
          />
          <div className="voice-style-actions">
            <span>{voiceSaved ? t.voiceStyleSaved : t.voiceStyleNote}</span>
            <button
              type="button"
              onClick={() => void handleVoiceSave()}
              disabled={model.isBusy || isSessionActive || !voiceDraft.trim()}
            >
              {t.voiceStyleSave}
            </button>
          </div>
        </details>
      </section>

      <section className="session-panel" aria-live="polite">
        {isSessionActive ? (
          <div className="session-topline">
            <div>
              <span className="state-chip">{stateText(model.machineState, preferences.locale)}</span>
            </div>
            <span className="trust-chip">{t.companionStatus}</span>
          </div>
        ) : null}

        {canCompanionContinue ? (
          <div className="agent-strip">
            <span className="agent-dot" aria-hidden="true" />
            <strong>{t.agent}</strong>
            <span className="agent-copy">{t.agentStable}</span>
          </div>
        ) : null}

        <div className="companion-presence">
          <div className="pulse-ring" aria-hidden="true">
            <span className="presence-mark" />
          </div>
          <p>
            {isSessionClosing || isSessionClosed
              ? currentLine(currentItem, preferences.locale, model.machineState)
              : model.isBusy
              ? t.preparing
              : audio.snapshot.isBuffering
                ? t.buffering
              : currentLine(currentItem, preferences.locale, model.machineState)}
          </p>
        </div>

        {canCompanionContinue ? (
          <div className="companion-actions">
            <button
              className="icon-action primary"
              type="button"
              onClick={() => (audio.snapshot.isPlaying ? audio.pause() : void audio.play())}
              disabled={!queue.length || model.isBusy}
              title={audio.snapshot.isPlaying ? t.quiet : t.listen}
              aria-label={audio.snapshot.isPlaying ? t.quiet : t.listen}
            >
              {audio.snapshot.isPlaying ? <EarOff size={20} /> : <Ear size={20} />}
              <span>{audio.snapshot.isPlaying ? t.quiet : t.listen}</span>
            </button>
            <button
              className="text-action"
              type="button"
              onClick={() => void endSession()}
              title={t.end}
              aria-label={t.end}
            >
              <MoonStar size={18} />
              {t.end}
            </button>
          </div>
        ) : null}

        {isSessionClosed ? (
          <div className="companion-actions">
            <button
              className="icon-action primary"
              type="button"
              onClick={resetToIdle}
              title={t.callAgain}
              aria-label={t.callAgain}
            >
              <MoonStar size={18} />
              <span>{t.callAgain}</span>
            </button>
          </div>
        ) : null}

        {model.mode === "talk" &&
        model.machineState === "OpeningTalk" &&
        model.continuationCount === 0 &&
        !model.safetyNotice ? (
          <form className="talk-strip" onSubmit={handleTalkSubmit}>
            <label htmlFor="talk-text">{t.talkLabel}</label>
            <textarea
              id="talk-text"
              value={talkText}
              onChange={(event) => setTalkText(event.target.value)}
              placeholder={t.talkPlaceholder}
              maxLength={160}
              disabled={model.isBusy || model.isExtending || turnsRemaining === 0}
            />
            <div className="talk-actions">
              <span>
                {model.isExtending
                  ? t.connectingStory
                  : t.autoStory}
              </span>
              <button
                type="submit"
                disabled={!talkText.trim() || model.isBusy || model.isExtending || turnsRemaining === 0}
              >
                <Send size={16} aria-hidden="true" />
                {t.send}
              </button>
              <button
                type="button"
                onClick={() => void moveToStory()}
                disabled={model.isBusy || model.isExtending}
              >
                <BookOpen size={16} aria-hidden="true" />
                {t.toStory}
              </button>
            </div>
          </form>
        ) : null}

        {model.safetyNotice ? (
          <div className="safety-notice" role="status">
            {model.safetyNotice}
          </div>
        ) : null}

        {isSessionActive ? (
          <details className="transcript-disclosure">
            <summary>{t.localRecord}</summary>
            <div className="transcript-list">
              {transcriptPreview.length ? (
                transcriptPreview.map((entry) => (
                  <p key={entry.id}>
                    {transcriptSpeaker(entry.role, preferences.locale) ? (
                      <span>{transcriptSpeaker(entry.role, preferences.locale)}</span>
                    ) : null}
                    {entry.text}
                  </p>
                ))
              ) : (
                <p>{t.noRecord}</p>
              )}
            </div>
          </details>
        ) : null}

        {canCompanionContinue && showDeveloperControls ? (
          <UsagePanel
            summary={model.usageSummary}
            queue={queue}
            ttsHealth={model.ttsHealth}
            llmHealth={model.llmHealth}
            onPrepareMore={() => void prepareMore({ force: true })}
            prepareMoreDisabled={!isSessionActive || model.isBusy || model.isExtending}
            onArmTtsFailure={armTtsFailure}
            ttsFailureArmed={model.ttsFailureArmed}
          />
        ) : null}
      </section>

      <aside className="side-rail" aria-label={t.memoryControls}>
        <details className="memory-drawer">
          <summary>{t.memoryControls}</summary>
          <MemoryCapsulePanel
            saveDisabled={!model.sessionId || model.isBusy}
            transcriptDeleteDisabled={!canDeleteCurrentTranscript}
            cloudSyncEnabled={memoryCloudEnabled}
            locale={preferences.locale}
            record={model.memoryRecord}
            onSave={saveMemoryCapsule}
            onDeleteCapsule={deleteMemoryCapsule}
            onDeleteTranscript={deleteCurrentTranscript}
            onExport={exportLocalData}
          />
        </details>
      </aside>
    </main>
  );
}
