import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MockUsageLedger } from "../api/mockUsageEndpoint";
import { createTextProvider, createTTSProvider } from "../providers/providerFactory";
import { getLocalLlmHealth, type LocalLlmHealth } from "../providers/localLlmHealth";
import { getLocalTtsHealth, type LocalTtsHealth } from "../providers/localTtsHealth";
import {
  ambient,
  buildSpeechItem,
  releaseAudioQueueItems,
  silence,
} from "../session/audioQueue";
import {
  assessGeneratedTextSafety,
  assessSafety,
  getGeneratedTextSafetyFallback,
  getSafetyResponse,
  safetyRules,
  stateDirective,
} from "../session/safety";
import {
  continuationSpec,
  createSessionPlan,
  type SessionLength,
  type SessionPlan,
} from "../session/sessionPlanner";
import {
  decidePrefetch,
  prefetchTtsFailureBridgeSilenceSec,
  prefetchTtsFailureRetryDelayMs,
  remainingPreparedAudioSec,
} from "../session/prefetchPolicy";
import { canTransition, initialActiveStateForMode } from "../session/stateMachine";
import {
  createContinuityDirective,
  createFallbackStoryText,
  createInitialCompactState,
  repairStoryCoherence,
  updateStoryCompactState,
} from "../session/storyContinuity";
import { storyRichPassageGap, type StoryDensity } from "../session/experienceDirector";
import { defaultPreferences, localStore } from "../storage/indexedDb";
import type {
  AppMode,
  AudioQueueItem,
  Locale,
  LocalTranscript,
  MemoryCapsule,
  MemoryCapsuleRecord,
  Preferences,
  SessionPhase,
  SessionState,
  TextProvider,
  TranscriptEntry,
  TTSProvider,
  UsageLedger,
  UsageSummary,
  UserNightState,
  VoiceTier,
} from "../types";
import { createId } from "../utils/id";
import { useAudioEngine } from "./useAudioEngine";

interface SessionModel {
  sessionId?: string;
  sessionStartedAtMs?: number;
  machineState: SessionState;
  stateHistory: SessionState[];
  mode: AppMode;
  nightState: UserNightState;
  turns: number;
  transcript?: LocalTranscript;
  compactState: string;
  safetyNotice?: string;
  isBusy: boolean;
  isExtending: boolean;
  continuationCount: number;
  ttsFailureArmed: boolean;
  usageSummary: UsageSummary;
  sessionPlan?: SessionPlan;
  llmHealth?: LocalLlmHealth;
  llmSetupNotice?: string;
  ttsHealth?: LocalTtsHealth;
  ttsSetupNotice?: string;
  memoryRecord?: MemoryCapsuleRecord;
}

interface SaveMemoryInput {
  consentGranted: boolean;
  avoid: string[];
  sleepyMotifs: string[];
}

interface TtsBudgetTracker {
  sessionId?: string;
  maxCostCents: number;
  spentCostCents: number;
  reservedCostCents: number;
}

const estimatedTtsCostByTier: Record<Exclude<Preferences["voiceTier"], "local">, number> = {
  sleep: 0.05,
  premium: 0.18,
  performance: 0.42,
};

function estimatedMinimumPaidTtsCost(voiceTier: VoiceTier) {
  return voiceTier === "local" ? 0 : estimatedTtsCostByTier[voiceTier];
}

const initialSummary: UsageSummary = {
  sessionId: "none",
  textEvents: 0,
  ttsEvents: 0,
  fallbackEvents: 0,
  playbackEvents: 0,
  memoryEvents: 0,
  estimatedCostCents: 0,
  actualCostCents: 0,
  totalAudioDurationSec: 0,
};

const initialModel: SessionModel = {
  machineState: "Idle",
  stateHistory: ["Idle"],
  mode: "talk",
  nightState: "sleepy",
  turns: 0,
  compactState: "",
  isBusy: false,
  isExtending: false,
  continuationCount: 0,
  ttsFailureArmed: false,
  usageSummary: initialSummary,
};

function createTranscript(
  sessionId: string,
  mode: AppMode,
  nightState: UserNightState,
  locale: Preferences["locale"],
): LocalTranscript {
  const now = new Date().toISOString();
  const compactState = createInitialCompactState({ mode, nightState });
  return {
    id: sessionId,
    mode,
    nightState,
    locale,
    createdAt: now,
    updatedAt: now,
    compactState,
    entries: [],
  };
}

function appendEntry(
  transcript: LocalTranscript,
  entry: Omit<TranscriptEntry, "id" | "createdAt">,
  compactState = transcript.compactState,
): LocalTranscript {
  const now = new Date().toISOString();
  return {
    ...transcript,
    compactState,
    updatedAt: now,
    entries: [
      ...transcript.entries,
      {
        ...entry,
        id: createId("entry"),
        createdAt: now,
      },
    ],
  };
}

function recentTail(transcript?: LocalTranscript) {
  if (!transcript) return "";
  return transcript.entries
    .slice(-4)
    .map((entry) => `${entry.role}: ${entry.text}`)
    .join("\n")
    .slice(-600);
}

function redactedSafetyInputText(locale: Locale) {
  return locale === "ja"
    ? "安全上の理由で、この入力本文は保存しません。"
    : "This input was not saved for safety.";
}

function stateForPhase(phase?: SessionPhase): SessionState | undefined {
  if (phase === "talk") return "OpeningTalk";
  if (phase === "onset") return "StoryOnset";
  if (phase === "taper") return "Taper";
  if (phase === "drift") return "Drift";
  return undefined;
}

function sessionElapsedSec(model: SessionModel) {
  if (!model.sessionStartedAtMs) return 0;
  return Math.max(0, (Date.now() - model.sessionStartedAtMs) / 1000);
}

function sessionEndingLeadSec(plan: SessionPlan) {
  if (plan.sessionLength === "morning") return 5 * 60;
  return Math.min(90, Math.max(45, Math.ceil(plan.targetClockSec * 0.025)));
}

function clampList(items: string[]) {
  return items
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 6);
}

function memoryCapsuleEndpoint() {
  const value = import.meta.env.VITE_MEMORY_CAPSULE_ENDPOINT as string | undefined;
  return value?.trim();
}

function downloadJson(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function splitForTts(text: string, phase: SessionPhase, storyDensity: StoryDensity = "sleep") {
  const maxChars: Record<StoryDensity, Record<SessionPhase, number>> = {
    sleep: {
      talk: 44,
      onset: 46,
      taper: 34,
      drift: 26,
    },
    story: {
      talk: 58,
      onset: 96,
      taper: 72,
      drift: 42,
    },
  };
  const limit = maxChars[storyDensity][phase];
  const sentences =
    text
      .replace(/\s+/g, " ")
      .split(/(?<=[。！？.!?])/u)
      .map((part) => part.trim())
      .filter(Boolean);
  const source = sentences.length ? sentences : [text.trim()].filter(Boolean);
  const segments: string[] = [];

  for (const sentence of source) {
    if (sentence.length <= limit) {
      segments.push(sentence);
      continue;
    }

    let working = sentence;
    while (working.length > limit) {
      const head = working.slice(0, limit);
      const breakAt = Math.max(head.lastIndexOf("、"), head.lastIndexOf(" "));
      const end = breakAt > limit * 0.45 ? breakAt + 1 : limit;
      segments.push(`${working.slice(0, end).replace(/[、,，。.!?？！]+$/g, "").trim()}。`);
      working = working.slice(end).trim();
    }
    if (working) segments.push(working);
  }

  const maxSegments: Record<StoryDensity, Record<SessionPhase, number>> = {
    sleep: {
      talk: 4,
      onset: 7,
      taper: 5,
      drift: 2,
    },
    story: {
      talk: 5,
      onset: 8,
      taper: 7,
      drift: 3,
    },
  };

  return segments.slice(0, maxSegments[storyDensity][phase]);
}

function normalizeForRepeatCheck(text: string) {
  return text
    .toLowerCase()
    .replace(/[、。！？!?.,\s「」『』"']/g, "")
    .trim();
}

function overlapRatio(a: string, b: string) {
  if (!a || !b) return 0;
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  if (longer.includes(shorter)) return shorter.length / longer.length;

  const chunks = new Set<string>();
  for (let index = 0; index <= shorter.length - 3; index += 1) {
    chunks.add(shorter.slice(index, index + 3));
  }
  if (!chunks.size) return 0;

  let shared = 0;
  for (const chunk of chunks) {
    if (longer.includes(chunk)) shared += 1;
  }
  return shared / chunks.size;
}

function guardRepeatedText(
  text: string,
  transcript: LocalTranscript,
  phase: SessionPhase,
  continuationCount: number,
) {
  const normalizedText = normalizeForRepeatCheck(text);
  if (!normalizedText) return { text, rewritten: false };

  const recentAssistantEntries = transcript.entries
    .filter((entry) => entry.role !== "user")
    .slice(-5)
    .map((entry) => normalizeForRepeatCheck(entry.text))
    .filter(Boolean);

  const isRepeated = recentAssistantEntries.some((recent) => overlapRatio(normalizedText, recent) > 0.72);
  if (!isRepeated) return { text, rewritten: false };

  if (phase === "talk") {
    return {
      text: continuationCount % 2 === 0
        ? "ここでは、答えを探さなくて大丈夫。声は少しずつ小さくして、眠りのほうへ移っていくね。"
        : "言葉が少なくても大丈夫。今夜は、静かなほうへゆっくり寄せていこう。",
      rewritten: true,
    };
  }

  return {
    text: createFallbackStoryText({
      compactState: transcript.compactState,
      phase,
      continuationCount,
    }),
    rewritten: true,
  };
}

export function useSleepSession() {
  const usageLedger = useMemo<UsageLedger>(() => new MockUsageLedger(), []);
  const textProvider = useMemo<TextProvider>(() => createTextProvider(), []);
  const ttsProvider = useMemo<TTSProvider & { failOnce?: () => void }>(() => createTTSProvider(), []);

  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences);
  const [queue, setQueue] = useState<AudioQueueItem[]>([]);
  const [model, setModel] = useState<SessionModel>(initialModel);
  const [prefetchPulse, setPrefetchPulse] = useState(0);

  const queueRef = useRef(queue);
  const modelRef = useRef(model);
  const preferencesRef = useRef(preferences);
  const prefetchBuildSecRef = useRef<number[]>([]);
  const prefetchTtsFailureRetryAtMsRef = useRef(0);
  const startInFlightRef = useRef(false);
  const extensionInFlightRef = useRef(false);
  const talkInFlightRef = useRef(false);
  const storyTransitionInFlightRef = useRef(false);
  const closedSessionIdsRef = useRef<Set<string>>(new Set());
  const clockCapFinalizedSessionIdsRef = useRef<Set<string>>(new Set());
  const ttsBudgetRef = useRef<TtsBudgetTracker>({
    maxCostCents: 0,
    spentCostCents: 0,
    reservedCostCents: 0,
  });
  const keepAudioAlive = Boolean(
    model.sessionId &&
      !model.safetyNotice &&
      model.machineState !== "Idle" &&
      model.machineState !== "Ending" &&
      model.machineState !== "MorningSummary",
  );
  const audio = useAudioEngine({
    sessionId: model.sessionId,
    queue,
    usageLedger,
    keepAlive: keepAudioAlive,
    locale: preferences.locale,
  });
  const audioSnapshotRef = useRef(audio.snapshot);

  useEffect(() => {
    audioSnapshotRef.current = audio.snapshot;
  }, [audio.snapshot]);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    modelRef.current = model;
  }, [model]);

  useEffect(() => {
    preferencesRef.current = preferences;
  }, [preferences]);

  const isClosedSession = useCallback((sessionId?: string) => {
    return Boolean(sessionId && closedSessionIdsRef.current.has(sessionId));
  }, []);

  const isActiveSession = useCallback((sessionId: string) => {
    return modelRef.current.sessionId === sessionId && !isClosedSession(sessionId);
  }, [isClosedSession]);

  useEffect(() => {
    let isMounted = true;
    void localStore.getPreferences().then((stored) => {
      if (!isMounted) return;
      setPreferences(stored);
      setModel((current) => ({ ...current, nightState: stored.nightState }));
    });
    void localStore.getMemoryCapsule("local-user").then((record) => {
      if (!isMounted || !record) return;
      setModel((current) => ({ ...current, memoryRecord: record }));
    });
    return () => {
      isMounted = false;
    };
  }, []);

  const refreshUsage = useCallback(
    async (sessionId = modelRef.current.sessionId) => {
      if (!sessionId) return;
      const usageSummary = await usageLedger.summarize(sessionId);
      setModel((current) => ({ ...current, usageSummary }));
    },
    [usageLedger],
  );

  const refreshTtsHealth = useCallback(async () => {
    const ttsHealth = await getLocalTtsHealth();
    if (ttsHealth.level === "ready") {
      prefetchTtsFailureRetryAtMsRef.current = 0;
    }
    setModel((current) => ({
      ...current,
      ttsHealth,
      ttsSetupNotice: ttsHealth.level === "ready" ? undefined : ttsHealth.statusText,
    }));
    return ttsHealth;
  }, []);

  const refreshLlmHealth = useCallback(async () => {
    const llmHealth = await getLocalLlmHealth();
    setModel((current) => ({
      ...current,
      llmHealth,
      llmSetupNotice: llmHealth.level === "ready" ? undefined : llmHealth.statusText,
    }));
    return llmHealth;
  }, []);

  useEffect(() => {
    if (!model.sessionId) return undefined;
    const timer = window.setInterval(() => void refreshUsage(model.sessionId), 1200);
    return () => window.clearInterval(timer);
  }, [model.sessionId, refreshUsage]);

  useEffect(() => {
    void refreshLlmHealth();
    void refreshTtsHealth();
  }, [refreshLlmHealth, refreshTtsHealth]);

  useEffect(() => {
    if (
      !model.sessionId ||
      model.machineState === "Idle" ||
      model.machineState === "Ending" ||
      model.machineState === "MorningSummary" ||
      model.ttsHealth?.level === "ready"
    ) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      void refreshTtsHealth();
    }, 10_000);

    return () => window.clearInterval(timer);
  }, [model.machineState, model.sessionId, model.ttsHealth?.level, refreshTtsHealth]);

  const transitionTo = useCallback(
    async (next: SessionState, sessionId = modelRef.current.sessionId) => {
      const currentModel = modelRef.current;
      if (currentModel.machineState === next) return;
      if (!canTransition(currentModel.machineState, next)) return;

      modelRef.current = {
        ...currentModel,
        machineState: next,
        stateHistory: [...currentModel.stateHistory, next],
      };

      setModel((current) => {
        if (current.machineState === next) return current;
        const allowed = canTransition(current.machineState, next);
        if (!allowed) return current;
        return {
          ...current,
          machineState: next,
          stateHistory: [...current.stateHistory, next],
        };
      });

      if (sessionId) {
        await usageLedger.record({
          sessionId,
          kind: "session_state_changed",
          sessionState: next,
          estimatedCostCents: 0,
          actualCostCents: 0,
        });
        await refreshUsage(sessionId);
      }
    },
    [refreshUsage, usageLedger],
  );

  const reserveTtsBudget = useCallback((sessionId: string, requestedMaxCostCents: number) => {
    const tracker = ttsBudgetRef.current;
    if (tracker.sessionId !== sessionId || tracker.maxCostCents <= 0) {
      return {
        permittedCostCents: Math.max(0, requestedMaxCostCents),
        finalize: (_actualCostCents: number) => undefined,
      };
    }

    const availableCents = Math.max(
      0,
      tracker.maxCostCents - tracker.spentCostCents - tracker.reservedCostCents,
    );
    const permittedCostCents = Math.min(
      Math.max(0, requestedMaxCostCents),
      availableCents,
    );
    tracker.reservedCostCents += permittedCostCents;

    let finalized = false;
    return {
      permittedCostCents,
      finalize: (actualCostCents: number) => {
        if (finalized) return;
        finalized = true;
        const latest = ttsBudgetRef.current;
        if (latest.sessionId !== sessionId) return;
        latest.reservedCostCents = Math.max(
          0,
          latest.reservedCostCents - permittedCostCents,
        );
        latest.spentCostCents += Math.min(
          permittedCostCents,
          Math.max(0, actualCostCents),
        );
      },
    };
  }, []);

  const remainingSessionCostBudget = useCallback((sessionId: string) => {
    const tracker = ttsBudgetRef.current;
    if (tracker.sessionId !== sessionId || tracker.maxCostCents <= 0) return Number.POSITIVE_INFINITY;
    return Math.max(0, tracker.maxCostCents - tracker.spentCostCents - tracker.reservedCostCents);
  }, []);

  const recordActualSessionCost = useCallback((sessionId: string, actualCostCents: number) => {
    const tracker = ttsBudgetRef.current;
    if (tracker.sessionId !== sessionId) return;
    tracker.spentCostCents += Math.max(0, actualCostCents);
  }, []);

  useEffect(() => {
    const next = stateForPhase(audio.snapshot.currentPhase);
    const current = modelRef.current.machineState;
    if (!next || current === next || current === "Ending" || current === "MorningSummary") return;
    if (canTransition(current, next)) {
      void transitionTo(next);
    }
  }, [audio.snapshot.currentPhase, transitionTo]);

  const persistTranscript = useCallback(async (transcript: LocalTranscript) => {
    const nextModel = {
      ...modelRef.current,
      transcript,
      compactState: transcript.compactState,
    };
    modelRef.current = nextModel;
    setModel((current) => ({
      ...current,
      transcript: nextModel.transcript,
      compactState: nextModel.compactState,
    }));
    await localStore.saveTranscript(transcript);
  }, []);

  const recordTextGeneration = useCallback(
    async (
      sessionId: string,
      phase: SessionPhase,
      providerResult: Awaited<ReturnType<TextProvider["generate"]>>,
    ) => {
      await usageLedger.record({
        sessionId,
        kind: "text_generated",
        phase,
        provider: providerResult.provider ?? "text-provider",
        estimatedCostCents: providerResult.tokenCostCents,
        actualCostCents: providerResult.tokenCostCents,
        metadata: {
          riskFlags: providerResult.riskFlags,
        },
      });
      recordActualSessionCost(sessionId, providerResult.tokenCostCents);
      await refreshUsage(sessionId);
    },
    [recordActualSessionCost, refreshUsage, usageLedger],
  );

  const generateText = useCallback(
    async (
      sessionId: string,
      transcript: LocalTranscript,
      mode: "talk" | "story" | "drift",
      phase: SessionPhase,
      maxChars: number,
      activeDirective = stateDirective(transcript.nightState, transcript.locale),
    ) => {
      const continuityDirective = createContinuityDirective({
        compactState: transcript.compactState,
        mode,
        phase,
        continuationCount: modelRef.current.continuationCount,
      });
      const result = await textProvider.generate({
        locale: transcript.locale,
        mode,
        userState: transcript.nightState,
        activeDirective: [activeDirective, continuityDirective].filter(Boolean).join("\n"),
        recentTail: recentTail(transcript),
        compactState: transcript.compactState,
        memoryCapsule: modelRef.current.memoryRecord?.capsule,
        safetyRules,
        maxChars,
      });
      const continuationCount = modelRef.current.continuationCount;
      const guarded = guardRepeatedText(result.text, transcript, phase, continuationCount);
      const providerOutputSafety = assessGeneratedTextSafety(guarded.text);
      const safeFallbackText = () =>
        mode === "talk"
          ? getGeneratedTextSafetyFallback(transcript.locale, mode)
          : createFallbackStoryText({
              compactState: transcript.compactState,
              phase,
              continuationCount,
            });
      const repaired = providerOutputSafety.blocked
        ? { text: safeFallbackText(), rewritten: true }
        : repairStoryCoherence({
            text: guarded.text,
            transcript,
            mode,
            phase,
            continuationCount,
          });
      const repairedOutputSafety = assessGeneratedTextSafety(repaired.text);
      const finalText = repairedOutputSafety.blocked ? safeFallbackText() : repaired.text;
      const riskFlags = [
        ...result.riskFlags,
        ...providerOutputSafety.flags,
        ...repairedOutputSafety.flags,
        ...(guarded.rewritten ? ["repeat_guard_rewrite"] : []),
        ...(repaired.rewritten && !providerOutputSafety.blocked ? ["coherence_guard_rewrite"] : []),
        ...(providerOutputSafety.blocked || repairedOutputSafety.blocked
          ? ["provider_output_safety_rewrite"]
          : []),
      ];
      const finalResult = {
        ...result,
        text: finalText,
        riskFlags,
        updatedCompactState: updateStoryCompactState({
          compactState: transcript.compactState,
          text: finalText,
          phase,
          mode,
        }),
      };

      await recordTextGeneration(sessionId, phase, finalResult);
      return finalResult;
    },
    [recordTextGeneration, textProvider],
  );

  const synthesizeWithStatus = useCallback(
    async (sessionId: string, text: string, phase: SessionPhase) => {
      const prefs = preferencesRef.current;
      const current = modelRef.current;
      const plan = current.sessionPlan;
      const phaseWindow = plan?.phaseWindows.find((item) => item.phase === phase);
      const desiredVoiceTier = phaseWindow?.voiceTier ?? prefs.voiceTier;
      const remainingBudgetCents = plan ? remainingSessionCostBudget(sessionId) : 1;
      const phaseBudgetCents = plan
        ? Math.max(0.4, plan.maxCostCents * (phaseWindow?.targetSpeechDensity ?? 0.1))
        : 1;
      const shouldUseLocalForBudget =
        desiredVoiceTier !== "local" &&
        remainingBudgetCents < estimatedMinimumPaidTtsCost(desiredVoiceTier);
      const voiceTier = shouldUseLocalForBudget ? "local" : desiredVoiceTier;
      const requestedMaxCostCents =
        !plan ? 1 : voiceTier !== "local" ? Math.min(phaseBudgetCents, remainingBudgetCents) : 0;
      const budgetReservation = reserveTtsBudget(sessionId, requestedMaxCostCents);
      let providerAttempted = false;
      let providerFailed = false;
      const trackedTtsProvider: TTSProvider = {
        synthesize: async (input) => {
          providerAttempted = true;
          try {
            return await ttsProvider.synthesize(input);
          } catch (error) {
            providerFailed = true;
            throw error;
          }
        },
      };
      const item = await buildSpeechItem({
        text,
        phase,
        locale: prefs.locale,
        voiceTier,
        voiceId: prefs.voiceId,
        voiceDescription: prefs.voiceDescription,
        speed: prefs.speed,
        maxCostCents: budgetReservation.permittedCostCents,
        sessionId,
        ttsProvider: trackedTtsProvider,
        usageLedger,
        onCostFinalized: budgetReservation.finalize,
      });
      if (providerFailed) {
        void refreshTtsHealth();
      }
      return {
        item,
        ttsFailed: providerFailed || (providerAttempted && item.type !== "speech"),
      };
    },
    [refreshTtsHealth, remainingSessionCostBudget, reserveTtsBudget, ttsProvider, usageLedger],
  );

  const replaceQueueForSession = useCallback(
    (sessionId: string, items: AudioQueueItem[]) => {
      if (isClosedSession(sessionId) || modelRef.current.sessionId !== sessionId) return false;
      releaseAudioQueueItems(queueRef.current);
      queueRef.current = items;
      setQueue(items);
      return true;
    },
    [isClosedSession],
  );

  const patchModelForSession = useCallback(
    (sessionId: string, patch: Partial<SessionModel>) => {
      if (modelRef.current.sessionId !== sessionId) return;
      modelRef.current = { ...modelRef.current, ...patch };
      setModel((current) => (
        current.sessionId === sessionId ? { ...current, ...patch } : current
      ));
    },
    [],
  );

  const appendQueueForSession = useCallback((sessionId: string, items: AudioQueueItem[]) => {
    if (isClosedSession(sessionId) || modelRef.current.sessionId !== sessionId) return false;
    setQueue((current) => {
      if (isClosedSession(sessionId) || modelRef.current.sessionId !== sessionId) return current;
      const next = [...current, ...items];
      queueRef.current = next;
      return next;
    });
    return true;
  }, [isClosedSession]);

  const trimQueueForSessionClock = useCallback((sessionId: string, maxRemainingSec: number) => {
    if (modelRef.current.sessionId !== sessionId) return;
    const remainingCapSec = Math.max(0, maxRemainingSec);
    setQueue((current) => {
      if (modelRef.current.sessionId !== sessionId || !current.length) return current;

      const audioSnapshot = audioSnapshotRef.current;
      const currentIndex = Math.min(Math.max(0, audioSnapshot.currentIndex), current.length);
      const elapsedCurrentSec =
        audioSnapshot.isPlaying && audioSnapshot.currentStartedAtMs
          ? Math.max(0, (Date.now() - audioSnapshot.currentStartedAtMs) / 1000)
          : 0;
      const next = current.slice(0, currentIndex);
      let budgetSec = remainingCapSec;
      const currentItem = current[currentIndex];
      const fallbackPhase = currentItem?.phase ?? current[current.length - 1]?.phase ?? "drift";

      if (currentItem) {
        next.push(currentItem);
        budgetSec -= Math.max(
          0,
          currentItem.durationSec - Math.min(currentItem.durationSec, elapsedCurrentSec),
        );
      }

      for (let index = currentIndex + 1; index < current.length && budgetSec > 0.5; index += 1) {
        const item = current[index];
        if (item.durationSec <= budgetSec + 0.25) {
          next.push(item);
          budgetSec -= item.durationSec;
          continue;
        }

        if (budgetSec >= 1 && item.type === "silence") {
          next.push(silence(budgetSec, item.phase));
        } else if (budgetSec >= 1 && item.type === "ambient") {
          next.push({ ...item, durationSec: budgetSec, loop: false });
        }
        budgetSec = 0;
      }

      if (budgetSec > 1 && remainingCapSec > 1) {
        next.push(silence(Math.min(budgetSec, 30), fallbackPhase));
      }

      releaseAudioQueueItems(current.filter((item) => !next.includes(item)));
      queueRef.current = next;
      return next;
    });
  }, []);

  const pruneCompletedQueue = useCallback(() => {
    const currentIndex = audioSnapshotRef.current.currentIndex;
    if (currentIndex <= 12) return;
    const dropCount = currentIndex - 2;
    const prunedCount = audio.pruneCompleted(dropCount);
    if (prunedCount <= 0) return;

    setQueue((current) => {
      releaseAudioQueueItems(current.slice(0, prunedCount));
      const next = current.slice(prunedCount);
      queueRef.current = next;
      return next;
    });
  }, [audio.pruneCompleted]);

  const beginSessionClockRamp = useCallback(
    async (sessionId: string) => {
      const current = modelRef.current;
      if (
        current.sessionId !== sessionId ||
        current.machineState === "Ending" ||
        current.machineState === "MorningSummary"
      ) {
        return;
      }

      closedSessionIdsRef.current.add(sessionId);
      extensionInFlightRef.current = false;
      patchModelForSession(sessionId, { isExtending: false, isBusy: false });
      await transitionTo("Ending", sessionId);
    },
    [patchModelForSession, transitionTo],
  );

  const finishSessionAtClockCap = useCallback(
    async (sessionId: string) => {
      if (clockCapFinalizedSessionIdsRef.current.has(sessionId)) return;
      clockCapFinalizedSessionIdsRef.current.add(sessionId);
      closedSessionIdsRef.current.add(sessionId);
      extensionInFlightRef.current = false;
      storyTransitionInFlightRef.current = false;
      patchModelForSession(sessionId, { isBusy: false, isExtending: false });
      await transitionTo("Ending", sessionId);

      const audioSnapshot = audioSnapshotRef.current;
      const currentItem = queueRef.current[audioSnapshot.currentIndex];
      const elapsedCurrentSec =
        audioSnapshot.isPlaying && audioSnapshot.currentStartedAtMs
          ? Math.max(0, (Date.now() - audioSnapshot.currentStartedAtMs) / 1000)
          : 0;
      const currentRemainingSec = currentItem
        ? Math.max(0, currentItem.durationSec - Math.min(currentItem.durationSec, elapsedCurrentSec))
        : 0;
      const naturalTailMs =
        currentRemainingSec > 0 && currentRemainingSec <= 8
          ? Math.ceil(currentRemainingSec * 1000 + 350)
          : 0;

      trimQueueForSessionClock(sessionId, Math.max(0, Math.min(currentRemainingSec, 8)));
      if (naturalTailMs > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, naturalTailMs));
        audio.stop({ fadeOutMs: 700 });
        await new Promise<void>((resolve) => window.setTimeout(resolve, 750));
      } else {
        audio.stop({ fadeOutMs: 2500 });
        await new Promise<void>((resolve) => window.setTimeout(resolve, 2550));
      }

      releaseAudioQueueItems(queueRef.current);
      queueRef.current = [];
      setQueue([]);
      await transitionTo("MorningSummary", sessionId);
      await refreshUsage(sessionId);
    },
    [audio, patchModelForSession, refreshUsage, transitionTo, trimQueueForSessionClock],
  );

  const recordPrefetchBuildLatency = useCallback((startedAtMs: number) => {
    const elapsedSec = Math.max(0, (performance.now() - startedAtMs) / 1000);
    if (elapsedSec < 0.2) return;
    prefetchBuildSecRef.current = [...prefetchBuildSecRef.current.slice(-5), elapsedSec];
  }, []);

  const observedPrefetchBuildSec = useCallback(() => {
    const samples = prefetchBuildSecRef.current;
    return samples.length ? Math.max(...samples) : undefined;
  }, []);

  const preparedAudioAheadSec = useCallback(() => {
    const audioSnapshot = audioSnapshotRef.current;
    return remainingPreparedAudioSec(queueRef.current, {
      isPlaying: audioSnapshot.isPlaying,
      currentIndex: audioSnapshot.currentIndex,
      currentStartedAtMs: audioSnapshot.currentStartedAtMs,
      nowMs: Date.now(),
    });
  }, []);

  const appendTtsFailureBridgeForSession = useCallback(
    (
      sessionId: string,
      phase: SessionPhase,
      targetPreparedAheadSec: number,
      maxPreparedAheadSec: number,
    ) => {
      const bridgeSec = prefetchTtsFailureBridgeSilenceSec({
        phase,
        remainingSec: preparedAudioAheadSec(),
        targetSec: targetPreparedAheadSec,
        maxPreparedAheadSec,
      });
      if (bridgeSec > 0) {
        appendQueueForSession(sessionId, [silence(bridgeSec, phase)]);
      }
      prefetchTtsFailureRetryAtMsRef.current =
        Date.now() + prefetchTtsFailureRetryDelayMs({ phase, bridgeSec });
      return bridgeSec;
    },
    [appendQueueForSession, preparedAudioAheadSec],
  );

  const bridgeTargetsForTtsFailure = useCallback((phase: SessionPhase) => {
    const plan = modelRef.current.sessionPlan;
    const targetPreparedAheadSec = phase === "drift" ? 360 : plan?.bufferTargetSec ?? 90;
    const maxPreparedAheadSec = Math.max(
      targetPreparedAheadSec + 60,
      phase === "drift" ? 420 : 180,
    );
    return { targetPreparedAheadSec, maxPreparedAheadSec };
  }, []);

  const bridgeTtsFailureForSession = useCallback(
    (sessionId: string, phase: SessionPhase) => {
      const { targetPreparedAheadSec, maxPreparedAheadSec } = bridgeTargetsForTtsFailure(phase);
      return appendTtsFailureBridgeForSession(
        sessionId,
        phase,
        targetPreparedAheadSec,
        maxPreparedAheadSec,
      );
    },
    [appendTtsFailureBridgeForSession, bridgeTargetsForTtsFailure],
  );

  const canAttemptTtsAfterFailureBackoff = useCallback(async () => {
    if (Date.now() >= prefetchTtsFailureRetryAtMsRef.current) return true;
    const health = await refreshTtsHealth();
    return health.level === "ready" || Date.now() >= prefetchTtsFailureRetryAtMsRef.current;
  }, [refreshTtsHealth]);

  const synthesizeRunWithStatus = useCallback(
    async (sessionId: string, text: string, phase: SessionPhase, gapSec: number) => {
      const storyDensity = modelRef.current.sessionPlan?.storyDensity ?? "sleep";
      const segments = splitForTts(text, phase, storyDensity);
      const items: AudioQueueItem[] = [];
      let ttsFailed = false;

      for (const [index, segment] of segments.entries()) {
        const result = await synthesizeWithStatus(sessionId, segment, phase);
        items.push(result.item);
        if (result.ttsFailed) {
          ttsFailed = true;
          break;
        }
        if (index < segments.length - 1 && gapSec > 0) {
          items.push(silence(gapSec, phase));
        }
      }

      return { items, ttsFailed };
    },
    [synthesizeWithStatus],
  );

  const buildStoryEntrance = useCallback(
    async (
      sessionId: string,
      transcript: LocalTranscript,
      includeTransition: boolean,
      emitQueue?: (items: AudioQueueItem[]) => void,
    ) => {
      let workingTranscript = transcript;
      const built: AudioQueueItem[] = [];
      let ttsFailed = false;
      const storyRich = modelRef.current.sessionPlan?.storyDensity === "story";
      const addItems = (items: AudioQueueItem[]) => {
        built.push(...items);
        emitQueue?.(items);
      };

      if (includeTransition) {
        const transitionText =
          "もう返事しなくて大丈夫。\nここからは、静かな物語に変えていくね。";
        if (!isActiveSession(sessionId)) {
          return { queue: emitQueue ? [] : built, transcript: workingTranscript };
        }
        workingTranscript = appendEntry(workingTranscript, {
          role: "assistant",
          text: transitionText,
          phase: "onset",
        });
        const transitionSpeech = await synthesizeRunWithStatus(
          sessionId,
          transitionText,
          "onset",
          storyRich ? 0 : 4,
        );
        ttsFailed = transitionSpeech.ttsFailed;
        addItems([
          ...transitionSpeech.items,
          silence(storyRich ? 1 : 6, "onset"),
        ]);
        if (ttsFailed) {
          return { queue: emitQueue ? [] : built, transcript: workingTranscript, ttsFailed };
        }
        if (!isActiveSession(sessionId)) {
          return { queue: emitQueue ? [] : built, transcript: workingTranscript, ttsFailed };
        }
      }

      const onsetMaxChars = storyRich ? 280 : 100;
      const onset = await generateText(
        sessionId,
        workingTranscript,
        "story",
        "onset",
        onsetMaxChars,
        storyRich
          ? "最初の寝物語。眠りを妨げない範囲で、同じ場面の細部を流れるように描写する。"
          : "最初の寝物語。短く、静かに、同じ声で続けやすい導入にする。",
      );
      if (!isActiveSession(sessionId)) {
        return { queue: emitQueue ? [] : built, transcript: workingTranscript, ttsFailed };
      }
      workingTranscript = appendEntry(
        workingTranscript,
        { role: "assistant", text: onset.text, phase: "onset", riskFlags: onset.riskFlags },
        onset.updatedCompactState ?? workingTranscript.compactState,
      );
      const onsetSpeech = await synthesizeRunWithStatus(
        sessionId,
        onset.text,
        "onset",
        storyRich ? 0 : 5,
      );
      ttsFailed = onsetSpeech.ttsFailed;
      addItems([
        ...onsetSpeech.items,
        silence(storyRich ? 1.2 : 10, "onset"),
      ]);
      if (ttsFailed) {
        return { queue: emitQueue ? [] : built, transcript: workingTranscript, ttsFailed };
      }

      if (!isActiveSession(sessionId)) {
        return { queue: emitQueue ? [] : built, transcript: workingTranscript, ttsFailed };
      }
      await persistTranscript(workingTranscript);

      return { queue: emitQueue ? [] : built, transcript: workingTranscript, ttsFailed };
    },
    [generateText, isActiveSession, persistTranscript, synthesizeRunWithStatus],
  );

  const buildContinuationQueue = useCallback(
    async (
      sessionId: string,
      transcript: LocalTranscript,
      continuationCount: number,
      emitQueue?: (items: AudioQueueItem[]) => void,
    ) => {
      const plan = modelRef.current.sessionPlan;
      const spec = plan
        ? continuationSpec(plan, continuationCount)
        : {
            phase: continuationCount < 1 ? "onset" : continuationCount < 4 ? "taper" : "drift",
            mode: continuationCount < 4 ? "story" : "drift",
            maxChars: continuationCount < 1 ? 120 : continuationCount < 4 ? 82 : 42,
            gapSec: continuationCount < 1 ? 14 : continuationCount < 4 ? 34 : 90,
            segmentGapSec: continuationCount < 4 ? 8 : 0,
            directive: "低刺激な寝物語を、直前の文を反復せずに続ける。",
          };
      const phase = spec.phase as SessionPhase;

      const generated = await generateText(
        sessionId,
        transcript,
        spec.mode as "story" | "drift",
        phase,
        spec.maxChars,
        spec.directive,
      );
      if (!isActiveSession(sessionId)) {
        return {
          queue: [],
          transcript,
          phase,
        };
      }
      const nextTranscript = appendEntry(
        transcript,
        {
          role: "assistant",
          text: generated.text,
          phase,
          riskFlags: generated.riskFlags,
        },
        generated.updatedCompactState ?? transcript.compactState,
      );
      const storyRich = modelRef.current.sessionPlan?.storyDensity === "story";
      const segments = splitForTts(
        generated.text,
        phase,
        storyRich ? "story" : "sleep",
      );
      const speechRun: AudioQueueItem[] = [];
      const segmentGap = spec.segmentGapSec;
      let ttsFailed = false;

      for (const [index, segment] of segments.entries()) {
        if (!isActiveSession(sessionId)) {
          return {
            queue: emitQueue ? [] : speechRun,
            transcript,
            phase,
            ttsFailed,
          };
        }
        const result = await synthesizeWithStatus(sessionId, segment, phase);
        const nextItems = [result.item];
        if (result.ttsFailed) {
          ttsFailed = true;
        }
        if (!result.ttsFailed && index < segments.length - 1 && segmentGap > 0) {
          nextItems.push(silence(segmentGap, phase));
        }
        speechRun.push(...nextItems);
        emitQueue?.(nextItems);
        if (ttsFailed) {
          return {
            queue: emitQueue ? [] : speechRun,
            transcript: nextTranscript,
            phase,
            ttsFailed,
          };
        }
      }

      if (!isActiveSession(sessionId)) {
        return {
          queue: emitQueue ? [] : speechRun,
          transcript: nextTranscript,
          phase,
          ttsFailed,
        };
      }
      const tailSilence = silence(
        storyRich ? storyRichPassageGap(phase, continuationCount) : spec.gapSec,
        phase,
      );
      speechRun.push(tailSilence);
      emitQueue?.([tailSilence]);
      await persistTranscript(nextTranscript);

      return {
        queue: emitQueue ? [] : speechRun,
        transcript: nextTranscript,
        phase,
        ttsFailed,
      };
    },
    [generateText, isActiveSession, persistTranscript, synthesizeWithStatus],
  );

  const startSession = useCallback(
    async (mode: AppMode, nightState: UserNightState) => {
      if (startInFlightRef.current) return;
      startInFlightRef.current = true;
      audio.stop();
      const sessionId = createId("session");
      closedSessionIdsRef.current.delete(sessionId);
      clockCapFinalizedSessionIdsRef.current.delete(sessionId);
      prefetchTtsFailureRetryAtMsRef.current = 0;
      const sessionStartedAtMs = Date.now();
      const nextPreferences = { ...preferencesRef.current, nightState };
      const transcript = createTranscript(sessionId, mode, nightState, nextPreferences.locale);
      const sessionPlan = createSessionPlan({ id: sessionId, mode, preferences: nextPreferences });
      ttsBudgetRef.current = {
        sessionId,
        maxCostCents: sessionPlan.maxCostCents,
        spentCostCents: 0,
        reservedCostCents: 0,
      };

      try {
        const [llmHealth, ttsHealth] = await Promise.all([refreshLlmHealth(), refreshTtsHealth()]);

        releaseAudioQueueItems(queueRef.current);
        queueRef.current = [];
        setQueue([]);
        preferencesRef.current = nextPreferences;
        setPreferences(nextPreferences);
        await localStore.savePreferences(nextPreferences);

        const nextModel: SessionModel = {
          ...initialModel,
          memoryRecord: modelRef.current.memoryRecord,
          sessionId,
          sessionStartedAtMs,
          mode,
          nightState,
          turns: 0,
          transcript,
          compactState: transcript.compactState,
          safetyNotice: undefined,
          isBusy: true,
          isExtending: false,
          continuationCount: 0,
          sessionPlan,
          llmHealth,
          llmSetupNotice: llmHealth.level === "ready" ? undefined : llmHealth.statusText,
          ttsHealth,
          ttsSetupNotice: ttsHealth.level === "ready" ? undefined : ttsHealth.statusText,
          usageSummary: { ...initialSummary, sessionId },
        };
        modelRef.current = nextModel;
        setModel(nextModel);

        await localStore.saveTranscript(transcript);
        await transitionTo("Preflight", sessionId);
        await usageLedger.record({
          sessionId,
          kind: "budget_reserved",
          sessionState: "Preflight",
          estimatedCostCents: 0,
          actualCostCents: 0,
          durationSec: sessionPlan.targetClockSec,
          metadata: {
            label: sessionPlan.label,
            maxCostCents: sessionPlan.maxCostCents,
            premiumVoiceUntilSec: sessionPlan.premiumVoiceUntilSec,
            noOverage: sessionPlan.noOverage,
          },
        });

        const beginInitialQueue = async (phase: SessionPhase, nextState: SessionState) => {
          if (!replaceQueueForSession(sessionId, [ambient(2, phase, true)])) return false;
          await transitionTo(nextState, sessionId);
          patchModelForSession(sessionId, { isBusy: false, isExtending: true });
          return true;
        };

        const finishInitialBuild = async (startedAtMs: number) => {
          recordPrefetchBuildLatency(startedAtMs);
          extensionInFlightRef.current = false;
          patchModelForSession(sessionId, { isExtending: false });
          await refreshUsage(sessionId);
        };
        const initialTargetPreparedAheadSec = sessionPlan.bufferTargetSec;
        const initialMaxPreparedAheadSec = Math.max(initialTargetPreparedAheadSec + 60, 180);

        if (mode === "talk") {
          if (!(await beginInitialQueue("talk", "OpeningTalk"))) return;
          extensionInFlightRef.current = true;
          void (async () => {
            const startedAtMs = performance.now();
            try {
              const opening = await generateText(sessionId, transcript, "talk", "talk", 74);
              if (isClosedSession(sessionId)) return;
              const openedTranscript = appendEntry(
                transcript,
                {
                  role: "assistant",
                  text: opening.text,
                  phase: "talk",
                  riskFlags: opening.riskFlags,
                },
                opening.updatedCompactState ?? transcript.compactState,
              );
              const openingSegments = splitForTts(opening.text, "talk", sessionPlan.storyDensity);
              let ttsFailed = false;
              for (const segment of openingSegments) {
                if (isClosedSession(sessionId)) return;
                const result = await synthesizeWithStatus(sessionId, segment, "talk");
                appendQueueForSession(sessionId, [
                  result.item,
                  ...(result.ttsFailed ? [] : [silence(4, "talk")]),
                ]);
                if (result.ttsFailed) {
                  ttsFailed = true;
                  appendTtsFailureBridgeForSession(
                    sessionId,
                    "talk",
                    initialTargetPreparedAheadSec,
                    initialMaxPreparedAheadSec,
                  );
                  break;
                }
              }
              if (!ttsFailed) {
                appendQueueForSession(sessionId, [silence(7, "talk")]);
                await persistTranscript(openedTranscript);
              }
            } finally {
              await finishInitialBuild(startedAtMs);
            }
          })();
        }

        if (mode === "story") {
          if (!(await beginInitialQueue("onset", "StoryOnset"))) return;
          extensionInFlightRef.current = true;
          void (async () => {
            const startedAtMs = performance.now();
            try {
              const story = await buildStoryEntrance(
                sessionId,
                transcript,
                false,
                (items) => appendQueueForSession(sessionId, items),
              );
              if (story.ttsFailed) {
                appendTtsFailureBridgeForSession(
                  sessionId,
                  "onset",
                  initialTargetPreparedAheadSec,
                  initialMaxPreparedAheadSec,
                );
              }
            } finally {
              await finishInitialBuild(startedAtMs);
            }
          })();
        }

        if (mode === "ambient") {
          if (!(await beginInitialQueue("drift", "Drift"))) return;
          extensionInFlightRef.current = true;
          appendQueueForSession(sessionId, [silence(18, "drift")]);
          void (async () => {
            const startedAtMs = performance.now();
            try {
              const drift = await generateText(sessionId, transcript, "drift", "drift", 54);
              if (isClosedSession(sessionId)) return;
              const driftTranscript = appendEntry(
                transcript,
                { role: "assistant", text: drift.text, phase: "drift", riskFlags: drift.riskFlags },
                drift.updatedCompactState ?? transcript.compactState,
              );
              const driftSpeech = await synthesizeRunWithStatus(sessionId, drift.text, "drift", 0);
              appendQueueForSession(sessionId, [
                ...driftSpeech.items,
                ...(driftSpeech.ttsFailed ? [] : [silence(75, "drift")]),
              ]);
              if (driftSpeech.ttsFailed) {
                appendTtsFailureBridgeForSession(
                  sessionId,
                  "drift",
                  initialTargetPreparedAheadSec,
                  initialMaxPreparedAheadSec,
                );
              } else {
                await persistTranscript(driftTranscript);
              }
            } finally {
              await finishInitialBuild(startedAtMs);
            }
          })();
        }
      } finally {
        startInFlightRef.current = false;
        patchModelForSession(sessionId, { isBusy: false });
        await refreshUsage(sessionId);
      }
    },
    [
      audio,
      buildStoryEntrance,
      generateText,
      persistTranscript,
      refreshUsage,
      appendQueueForSession,
      appendTtsFailureBridgeForSession,
      patchModelForSession,
      recordPrefetchBuildLatency,
      synthesizeRunWithStatus,
      synthesizeWithStatus,
      transitionTo,
      usageLedger,
      refreshLlmHealth,
      refreshTtsHealth,
      isClosedSession,
      replaceQueueForSession,
    ],
  );

  const moveToStory = useCallback(async () => {
    const current = modelRef.current;
    if (!current.sessionId || !current.transcript || current.isBusy || storyTransitionInFlightRef.current) return;
    if (current.continuationCount > 0 && current.mode === "talk") return;
    storyTransitionInFlightRef.current = true;
    setModel((state) => ({ ...state, isBusy: true }));
    try {
      if (!(await canAttemptTtsAfterFailureBackoff())) return;
      if (!isActiveSession(current.sessionId)) return;
      const story = await buildStoryEntrance(current.sessionId, current.transcript, true);
      appendQueueForSession(current.sessionId, story.queue);
      if (story.ttsFailed) {
        bridgeTtsFailureForSession(current.sessionId, "onset");
      } else {
        patchModelForSession(current.sessionId, {
          continuationCount: Math.max(modelRef.current.continuationCount, 1),
        });
        await transitionTo("StoryOnset", current.sessionId);
      }
    } finally {
      storyTransitionInFlightRef.current = false;
      setModel((state) => ({ ...state, isBusy: false }));
      await refreshUsage(current.sessionId);
    }
  }, [
    appendQueueForSession,
    bridgeTtsFailureForSession,
    buildStoryEntrance,
    canAttemptTtsAfterFailureBackoff,
    isActiveSession,
    patchModelForSession,
    refreshUsage,
    transitionTo,
  ]);

  const prepareMore = useCallback(
    async (options?: {
      force?: boolean;
      targetPreparedAheadSec?: number;
      maxPreparedAheadSec?: number;
    }) => {
      const current = modelRef.current;
      if (
        extensionInFlightRef.current ||
        !current.sessionId ||
        !current.transcript ||
        current.safetyNotice ||
        current.machineState === "Ending" ||
        current.machineState === "MorningSummary" ||
        current.isExtending ||
        current.isBusy
      ) {
        return;
      }

      if (!options?.force && queueRef.current.length === 0) return;
      if (
        current.sessionPlan &&
        sessionElapsedSec(current) >= current.sessionPlan.targetClockSec - sessionEndingLeadSec(current.sessionPlan)
      ) {
        return;
      }

      const sessionId = current.sessionId;
      const startedAtMs = performance.now();
      const targetPreparedAheadSec = Math.min(
        options?.targetPreparedAheadSec ?? current.sessionPlan?.bufferTargetSec ?? 90,
        options?.maxPreparedAheadSec ?? Number.POSITIVE_INFINITY,
      );
      const maxPreparedAheadSec =
        options?.maxPreparedAheadSec ?? Math.max(targetPreparedAheadSec + 60, 180);
      const preparedAheadSec = preparedAudioAheadSec;
      const emitForSession = (items: AudioQueueItem[]) => {
        appendQueueForSession(sessionId, items);
      };
      if (Date.now() < prefetchTtsFailureRetryAtMsRef.current) return;

      extensionInFlightRef.current = true;
      setModel((state) => ({ ...state, isExtending: true }));
      try {
        if (preparedAheadSec() >= maxPreparedAheadSec) return;

        if (
          current.mode === "talk" &&
          current.machineState === "OpeningTalk" &&
          current.continuationCount === 0
        ) {
          if (!storyTransitionInFlightRef.current) {
            storyTransitionInFlightRef.current = true;
            try {
              const story = await buildStoryEntrance(
                sessionId,
                current.transcript,
                true,
                emitForSession,
              );
              if (story.queue.length) appendQueueForSession(sessionId, story.queue);
              if (story.ttsFailed) {
                appendTtsFailureBridgeForSession(
                  sessionId,
                  "onset",
                  targetPreparedAheadSec,
                  maxPreparedAheadSec,
                );
              } else {
                patchModelForSession(sessionId, {
                  continuationCount: Math.max(modelRef.current.continuationCount, 1),
                });
                prefetchTtsFailureRetryAtMsRef.current = 0;
              }
            } finally {
              storyTransitionInFlightRef.current = false;
            }
          }
          return;
        }

        let workingTranscript = current.transcript;
        let workingContinuationCount = current.continuationCount;
        const maxCycles =
          current.machineState === "Drift"
            ? 1
            : current.sessionPlan?.storyDensity === "story"
              ? 3
              : 2;

        for (let cycle = 0; cycle < maxCycles; cycle += 1) {
          if (!isActiveSession(sessionId)) break;
          if (!options?.force && preparedAheadSec() >= targetPreparedAheadSec) break;
          if (preparedAheadSec() >= maxPreparedAheadSec) break;

          if (current.sessionPlan && remainingSessionCostBudget(sessionId) <= 0) {
            const fallbackPhase: SessionPhase = current.machineState === "Drift"
              ? "drift"
              : current.machineState === "Taper"
                ? "taper"
                : "onset";
            appendQueueForSession(sessionId, [
              silence(fallbackPhase === "drift" ? 150 : 75, fallbackPhase),
            ]);
            break;
          }

          const beforeBuildSec = preparedAheadSec();
          const continuation = await buildContinuationQueue(
            sessionId,
            workingTranscript,
            workingContinuationCount,
            emitForSession,
          );
          if (!isActiveSession(sessionId)) break;
          if (continuation.queue.length) appendQueueForSession(sessionId, continuation.queue);

          if (continuation.ttsFailed) {
            appendTtsFailureBridgeForSession(
              sessionId,
              continuation.phase,
              targetPreparedAheadSec,
              maxPreparedAheadSec,
            );
            break;
          }

          workingTranscript = continuation.transcript;
          workingContinuationCount += 1;
          patchModelForSession(sessionId, {
            continuationCount: workingContinuationCount,
            transcript: workingTranscript,
            compactState: workingTranscript.compactState,
          });
          prefetchTtsFailureRetryAtMsRef.current = 0;
          if (preparedAheadSec() <= beforeBuildSec + 1) break;
        }
      } finally {
        recordPrefetchBuildLatency(startedAtMs);
        extensionInFlightRef.current = false;
        setModel((state) => ({ ...state, isExtending: false }));
        await refreshUsage(sessionId);
      }
    },
    [
      appendQueueForSession,
      appendTtsFailureBridgeForSession,
      buildContinuationQueue,
      buildStoryEntrance,
      isActiveSession,
      patchModelForSession,
      preparedAudioAheadSec,
      recordPrefetchBuildLatency,
      refreshUsage,
      remainingSessionCostBudget,
    ],
  );

  useEffect(() => {
    if (
      !model.sessionId ||
      model.machineState === "Idle" ||
      model.machineState === "Ending" ||
      model.machineState === "MorningSummary"
    ) {
      return undefined;
    }

    const timer = window.setInterval(() => {
      setPrefetchPulse((value) => (value + 1) % 1_000_000);
    }, 2500);

    return () => window.clearInterval(timer);
  }, [model.machineState, model.sessionId]);

  useEffect(() => {
    pruneCompletedQueue();

    const current = modelRef.current;
    const plan = current.sessionPlan;
    if (
      !current.sessionId ||
      !plan ||
      current.machineState === "Idle" ||
      current.machineState === "MorningSummary"
    ) {
      return;
    }

    const elapsedSec = sessionElapsedSec(current);
    const remainingToCapSec = plan.targetClockSec - elapsedSec;

    if (remainingToCapSec <= 0) {
      void finishSessionAtClockCap(current.sessionId);
      return;
    }

    if (remainingToCapSec <= sessionEndingLeadSec(plan)) {
      trimQueueForSessionClock(current.sessionId, remainingToCapSec);
      void beginSessionClockRamp(current.sessionId);
    }
  }, [
    audio.snapshot.currentIndex,
    audio.snapshot.currentStartedAtMs,
    beginSessionClockRamp,
    finishSessionAtClockCap,
    model.machineState,
    model.sessionId,
    prefetchPulse,
    pruneCompletedQueue,
    trimQueueForSessionClock,
  ]);

  useEffect(() => {
    const current = modelRef.current;
    if (!current.sessionId || current.isBusy || current.isExtending) return;
    if (
      current.machineState === "Idle" ||
      current.machineState === "Ending" ||
      current.machineState === "MorningSummary"
    ) {
      return;
    }
    if (
      current.sessionPlan &&
      sessionElapsedSec(current) >= current.sessionPlan.targetClockSec - sessionEndingLeadSec(current.sessionPlan)
    ) {
      return;
    }

    const decision = decidePrefetch({
      queue: queueRef.current,
      snapshot: {
        isPlaying: audio.snapshot.isPlaying,
        currentIndex: audio.snapshot.currentIndex,
        currentStartedAtMs: audio.snapshot.currentStartedAtMs,
        nowMs: Date.now(),
      },
      plan: current.sessionPlan,
      state: current.machineState,
      observedBuildSec: observedPrefetchBuildSec(),
    });

    if (
      current.mode === "talk" &&
      current.machineState === "OpeningTalk" &&
      current.continuationCount === 0 &&
      current.turns < preferencesRef.current.conversationLimitTurns
    ) {
      const isNearTalkTail =
        decision.remainingSec <= 8 ||
        (queueRef.current.length > 0 && audio.snapshot.currentIndex >= queueRef.current.length - 1);
      if (!isNearTalkTail) return;
    }

    if (decision.shouldPrepare) {
      void prepareMore({
        force: decision.reason === "empty_queue",
        targetPreparedAheadSec: decision.targetSec,
        maxPreparedAheadSec: decision.maxPreparedAheadSec,
      });
    }
  }, [
    audio.snapshot.currentIndex,
    audio.snapshot.currentStartedAtMs,
    audio.snapshot.isPlaying,
    model.continuationCount,
    model.isBusy,
    model.isExtending,
    model.machineState,
    model.turns,
    observedPrefetchBuildSec,
    prefetchPulse,
    prepareMore,
    queue.length,
  ]);

  const submitTalk = useCallback(
    async (text: string) => {
      const current = modelRef.current;
      if (
        talkInFlightRef.current ||
        !current.sessionId ||
        !current.transcript ||
        current.isBusy ||
        current.isExtending
      ) {
        return;
      }
      const trimmed = text.trim();
      if (!trimmed) return;

      talkInFlightRef.current = true;
      setModel((state) => ({ ...state, isBusy: true }));

      try {
        const safety = assessSafety(trimmed);
        let workingTranscript = current.transcript;

        if (safety.blocked) {
          workingTranscript = appendEntry(current.transcript, {
            role: "user",
            text: redactedSafetyInputText(current.transcript.locale),
            phase: "talk",
            riskFlags: safety.flags,
          });
          const safetyText = getSafetyResponse(workingTranscript.locale);
          workingTranscript = appendEntry(workingTranscript, {
            role: "assistant",
            text: safetyText,
            phase: "talk",
            riskFlags: safety.flags,
          });
          await persistTranscript(workingTranscript);
          const canAttemptSafetySpeech = await canAttemptTtsAfterFailureBackoff();
          if (canAttemptSafetySpeech) {
            const safetySpeech = await synthesizeRunWithStatus(current.sessionId, safetyText, "talk", 4);
            appendQueueForSession(current.sessionId, [
              ...safetySpeech.items,
              ...(safetySpeech.ttsFailed ? [] : [silence(12, "talk")]),
            ]);
            if (safetySpeech.ttsFailed) {
              bridgeTtsFailureForSession(current.sessionId, "talk");
            }
          } else {
            bridgeTtsFailureForSession(current.sessionId, "talk");
          }
          await usageLedger.record({
            sessionId: current.sessionId,
            kind: "safety_blocked",
            phase: "talk",
            estimatedCostCents: 0,
            actualCostCents: 0,
            metadata: { flags: safety.flags, inputStored: false },
          });
          setModel((state) => ({
            ...state,
            safetyNotice: safetyText,
            turns: state.turns + 1,
          }));
          await transitionTo("Ending", current.sessionId);
          return;
        }

        workingTranscript = appendEntry(current.transcript, {
          role: "user",
          text: trimmed,
          phase: "talk",
          riskFlags: safety.flags,
        });

        if (!(await canAttemptTtsAfterFailureBackoff())) {
          await persistTranscript(workingTranscript);
          return;
        }

        const response = await generateText(
          current.sessionId,
          workingTranscript,
          "talk",
          "talk",
          96,
        );
        workingTranscript = appendEntry(
          workingTranscript,
          {
            role: "assistant",
            text: response.text,
            phase: "talk",
            riskFlags: response.riskFlags,
          },
          response.updatedCompactState ?? workingTranscript.compactState,
        );
        const responseSpeech = await synthesizeRunWithStatus(current.sessionId, response.text, "talk", 4);
        appendQueueForSession(current.sessionId, [
          ...responseSpeech.items,
          ...(responseSpeech.ttsFailed ? [] : [silence(6, "talk")]),
        ]);
        if (responseSpeech.ttsFailed) {
          const userOnlyTranscript = {
            ...workingTranscript,
            compactState: current.transcript.compactState,
            entries: workingTranscript.entries.slice(0, -1),
          };
          await persistTranscript(userOnlyTranscript);
          bridgeTtsFailureForSession(current.sessionId, "talk");
          return;
        }
        await persistTranscript(workingTranscript);

        const nextTurns = current.turns + 1;
        setModel((state) => ({ ...state, turns: nextTurns }));

        if (
          !responseSpeech.ttsFailed &&
          nextTurns >= preferencesRef.current.conversationLimitTurns &&
          current.continuationCount === 0 &&
          !storyTransitionInFlightRef.current
        ) {
          storyTransitionInFlightRef.current = true;
          try {
            const story = await buildStoryEntrance(current.sessionId, workingTranscript, true);
            appendQueueForSession(current.sessionId, story.queue);
            if (story.ttsFailed) {
              bridgeTtsFailureForSession(current.sessionId, "onset");
            } else {
              patchModelForSession(current.sessionId, {
                continuationCount: Math.max(modelRef.current.continuationCount, 1),
              });
              await transitionTo("StoryOnset", current.sessionId);
            }
          } finally {
            storyTransitionInFlightRef.current = false;
          }
        }
      } finally {
        talkInFlightRef.current = false;
        setModel((state) => ({ ...state, isBusy: false }));
        await refreshUsage(current.sessionId);
      }
    },
    [
      appendQueueForSession,
      bridgeTtsFailureForSession,
      buildStoryEntrance,
      canAttemptTtsAfterFailureBackoff,
      generateText,
      patchModelForSession,
      persistTranscript,
      refreshUsage,
      synthesizeRunWithStatus,
      transitionTo,
      usageLedger,
    ],
  );

  const endSession = useCallback(async () => {
    const current = modelRef.current;
    audio.stop();
    if (current.sessionId) {
      closedSessionIdsRef.current.add(current.sessionId);
    }
    prefetchTtsFailureRetryAtMsRef.current = 0;
    releaseAudioQueueItems(queueRef.current);
    queueRef.current = [];
    setQueue([]);
    if (current.sessionId) {
      await transitionTo("Ending", current.sessionId);
      await transitionTo("MorningSummary", current.sessionId);
      await refreshUsage(current.sessionId);
    }
  }, [audio, refreshUsage, transitionTo]);

  const resetToIdle = useCallback(() => {
    if (modelRef.current.sessionId) {
      closedSessionIdsRef.current.add(modelRef.current.sessionId);
    }
    prefetchTtsFailureRetryAtMsRef.current = 0;
    audio.stop();
    releaseAudioQueueItems(queueRef.current);
    setQueue([]);
    queueRef.current = [];
    ttsBudgetRef.current = {
      maxCostCents: 0,
      spentCostCents: 0,
      reservedCostCents: 0,
    };
    const nextModel = {
      ...initialModel,
      nightState: modelRef.current.nightState,
      memoryRecord: modelRef.current.memoryRecord,
    };
    modelRef.current = nextModel;
    setModel(nextModel);
  }, [audio]);

  const armTtsFailure = useCallback(() => {
    ttsProvider.failOnce?.();
    setModel((current) => ({ ...current, ttsFailureArmed: true }));
    window.setTimeout(() => {
      setModel((current) => ({ ...current, ttsFailureArmed: false }));
    }, 2400);
  }, [ttsProvider]);

  const memoryCloudEnabled = Boolean(memoryCapsuleEndpoint());

  const saveMemoryCapsule = useCallback(
    async ({ consentGranted, avoid, sleepyMotifs }: SaveMemoryInput) => {
      const current = modelRef.current;
      if (!consentGranted || !current.sessionId) return;

      const capsule: MemoryCapsule = {
        userId: "local-user",
        locale: preferencesRef.current.locale,
        preferredEntry:
          current.mode === "talk"
            ? "brief_empathy"
            : current.mode === "story"
              ? "direct_story"
              : "ambient_first",
        avoid: clampList(avoid),
        sleepyMotifs: clampList(sleepyMotifs),
        preferredVoiceId: preferencesRef.current.voiceId,
        preferredSessionLength: preferencesRef.current.preferredSessionLength,
        conversationLimitTurns: preferencesRef.current.conversationLimitTurns,
        lastStoryState: current.compactState,
        updatedAt: new Date().toISOString(),
      };

      const endpoint = memoryCapsuleEndpoint();
      const syncOptions: Parameters<typeof localStore.saveMemoryCapsuleWithConsent>[1] = endpoint
        ? {
            consentScope: "cloud_memory_capsule_only",
            syncedAt: new Date().toISOString(),
            syncProvider: endpoint,
          }
        : {
            consentScope: "local_memory_capsule_only",
          };

      if (endpoint) {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId: current.sessionId,
            consent: true,
            patch: capsule,
            transcriptIncluded: false,
          }),
        });
        if (!response.ok) {
          throw new Error(`Memory Capsule cloud save failed: ${response.status}`);
        }
      }

      const record = await localStore.saveMemoryCapsuleWithConsent(capsule, syncOptions);
      const nextPreferences = { ...preferencesRef.current, memoryConsent: true };
      preferencesRef.current = nextPreferences;
      setPreferences(nextPreferences);
      await localStore.savePreferences(nextPreferences);
      setModel((state) => ({ ...state, memoryRecord: record }));
      await usageLedger.record({
        sessionId: current.sessionId,
        kind: "memory_consent_saved",
        estimatedCostCents: 0,
        actualCostCents: 0,
        metadata: {
          consentScope: record.consentScope,
          transcriptIncluded: record.transcriptIncluded,
        },
      });
      await refreshUsage(current.sessionId);
    },
    [refreshUsage, usageLedger],
  );

  const deleteMemoryCapsule = useCallback(async () => {
    await localStore.deleteMemoryCapsule("local-user");
    const nextPreferences = { ...preferencesRef.current, memoryConsent: false };
    preferencesRef.current = nextPreferences;
    setPreferences(nextPreferences);
    await localStore.savePreferences(nextPreferences);
    modelRef.current = { ...modelRef.current, memoryRecord: undefined };
    setModel((state) => ({ ...state, memoryRecord: undefined }));
  }, []);

  const deleteCurrentTranscript = useCallback(async () => {
    const current = modelRef.current;
    if (
      !current.sessionId ||
      (current.machineState !== "Ending" && current.machineState !== "MorningSummary")
    ) {
      return;
    }
    await localStore.deleteTranscript(current.sessionId);
    modelRef.current = {
      ...modelRef.current,
      transcript: modelRef.current.transcript?.id === current.sessionId
        ? undefined
        : modelRef.current.transcript,
    };
    setModel((state) => ({
      ...state,
      transcript: state.transcript?.id === current.sessionId ? undefined : state.transcript,
    }));
  }, []);

  const exportLocalData = useCallback(async () => {
    const archive = await localStore.exportLocalArchive();
    downloadJson(`suu-local-data-${new Date().toISOString().slice(0, 10)}.json`, archive);
  }, []);

  const selectNightState = useCallback(
    async (nightState: UserNightState) => {
      const nextPreferences = { ...preferencesRef.current, nightState };
      preferencesRef.current = nextPreferences;
      setPreferences(nextPreferences);
      setModel((current) => ({ ...current, nightState }));
      await localStore.savePreferences(nextPreferences);
    },
    [],
  );

  const selectSessionLength = useCallback(
    async (preferredSessionLength: SessionLength) => {
      const nextPreferences = { ...preferencesRef.current, preferredSessionLength };
      preferencesRef.current = nextPreferences;
      setPreferences(nextPreferences);
      await localStore.savePreferences(nextPreferences);
    },
    [],
  );

  const selectLocale = useCallback(async (locale: Locale) => {
    const nextPreferences = { ...preferencesRef.current, locale };
    preferencesRef.current = nextPreferences;
    setPreferences(nextPreferences);
    await localStore.savePreferences(nextPreferences);
  }, []);

  const selectVoiceDescription = useCallback(async (voiceDescription: string) => {
    const cleaned = voiceDescription.trim().slice(0, 320);
    const nextPreferences = {
      ...preferencesRef.current,
      voiceId: cleaned ? "suu_custom_saved" : defaultPreferences.voiceId,
      voiceDescription: cleaned || defaultPreferences.voiceDescription,
    };
    preferencesRef.current = nextPreferences;
    setPreferences(nextPreferences);
    await localStore.savePreferences(nextPreferences);
  }, []);

  return {
    model,
    preferences,
    queue,
    audio,
    usageLedger,
    safetyRules,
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
    refreshTtsHealth,
    saveMemoryCapsule,
    deleteMemoryCapsule,
    deleteCurrentTranscript,
    exportLocalData,
    memoryCloudEnabled,
    armTtsFailure,
  };
}
