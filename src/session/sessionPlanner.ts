import type { AppMode, Preferences, SessionPhase, SessionState, VoiceTier } from "../types";
import { decideExperience, type StoryDensity } from "./experienceDirector";

export type SessionLength = Preferences["preferredSessionLength"];

export interface PhaseWindow {
  phase: SessionPhase;
  startsAtSec: number;
  endsAtSec: number;
  targetSpeechDensity: number;
  voiceTier: VoiceTier;
  maxChars: number;
  silenceAfterSec: number;
}

export interface SessionPlan {
  id: string;
  mode: AppMode;
  sessionLength: SessionLength;
  storyDensity: StoryDensity;
  experienceReason: string;
  label: string;
  targetClockSec: number;
  maxCostCents: number;
  premiumVoiceUntilSec: number;
  noOverage: true;
  bufferTargetSec: number;
  createdAt: string;
  phaseWindows: PhaseWindow[];
}

export interface ContinuationSpec {
  phase: SessionPhase;
  mode: "story" | "drift";
  maxChars: number;
  gapSec: number;
  segmentGapSec: number;
  targetPreparedAheadSec: number;
  maxCostCents: number;
  voiceTier: VoiceTier;
  directive: string;
}

const labels: Record<SessionLength, string> = {
  "45m": "45分",
  "90m": "90分",
  morning: "朝まで",
};

const targetClockSec: Record<SessionLength, number> = {
  "45m": 45 * 60,
  "90m": 90 * 60,
  morning: 8 * 60 * 60,
};

const maxCostCents: Record<StoryDensity, Record<SessionLength, number>> = {
  sleep: {
    "45m": 12,
    "90m": 18,
    morning: 24,
  },
  story: {
    "45m": 20,
    "90m": 32,
    morning: 42,
  },
};

export function createSessionPlan(input: {
  id: string;
  mode: AppMode;
  preferences: Preferences;
}): SessionPlan {
  const length = input.preferences.preferredSessionLength;
  const experience = decideExperience({
    mode: input.mode,
    nightState: input.preferences.nightState,
    sessionLength: length,
  });
  const storyDensity = experience.storyDensity;
  const storyRich = storyDensity === "story";
  const targetSec = targetClockSec[length];
  const onsetEnd = length === "45m" ? 20 * 60 : 25 * 60;
  const taperEnd = length === "45m" ? 45 * 60 : 60 * 60;

  return {
    id: input.id,
    mode: input.mode,
    sessionLength: length,
    storyDensity,
    experienceReason: experience.reason,
    label: labels[length],
    targetClockSec: targetSec,
    maxCostCents: maxCostCents[storyDensity][length],
    premiumVoiceUntilSec: onsetEnd,
    noOverage: true,
    bufferTargetSec: storyRich
      ? length === "45m"
        ? 180
        : length === "90m"
          ? 240
          : 300
      : length === "45m"
        ? 90
        : length === "90m"
          ? 120
          : 150,
    createdAt: new Date().toISOString(),
    phaseWindows: [
      {
        phase: "talk",
        startsAtSec: 0,
        endsAtSec: 5 * 60,
        targetSpeechDensity: input.mode === "talk" ? (storyRich ? 0.45 : 0.38) : 0,
        voiceTier: "premium",
        maxChars: storyRich ? 120 : 90,
        silenceAfterSec: storyRich ? 4 : 6,
      },
      {
        phase: "onset",
        startsAtSec: input.mode === "talk" ? 5 * 60 : 0,
        endsAtSec: onsetEnd,
        targetSpeechDensity: storyRich ? 0.55 : 0.28,
        voiceTier: "sleep",
        maxChars: storyRich ? 360 : 180,
        silenceAfterSec: storyRich ? 2 : 14,
      },
      {
        phase: "taper",
        startsAtSec: onsetEnd,
        endsAtSec: taperEnd,
        targetSpeechDensity: storyRich ? 0.32 : 0.12,
        voiceTier: "sleep",
        maxChars: storyRich ? 260 : 120,
        silenceAfterSec: storyRich ? 6 : 34,
      },
      {
        phase: "drift",
        startsAtSec: taperEnd,
        endsAtSec: targetSec,
        targetSpeechDensity: storyRich ? 0.08 : 0.035,
        voiceTier: "local",
        maxChars: storyRich ? 90 : 48,
        silenceAfterSec: storyRich ? (length === "45m" ? 45 : 75) : length === "45m" ? 90 : 150,
      },
    ],
  };
}

export function continuationSpec(plan: SessionPlan, continuationCount: number): ContinuationSpec {
  const storyRich = plan.storyDensity === "story";
  const onsetTurns = storyRich
    ? plan.sessionLength === "45m"
      ? 6
      : 8
    : plan.sessionLength === "45m"
      ? 2
      : 3;
  const taperTurns = storyRich
    ? plan.sessionLength === "45m"
      ? 14
      : 20
    : plan.sessionLength === "45m"
      ? 5
      : 8;
  const phase: SessionPhase =
    continuationCount < onsetTurns ? "onset" : continuationCount < taperTurns ? "taper" : "drift";
  const window = plan.phaseWindows.find((item) => item.phase === phase) ?? plan.phaseWindows[1];
  const gapSec =
    phase === "onset"
      ? window.silenceAfterSec
      : phase === "taper"
        ? storyRich
          ? Math.min(16, window.silenceAfterSec + continuationCount * 0.85)
          : Math.min(70, window.silenceAfterSec + continuationCount * 4)
        : window.silenceAfterSec;

  return {
    phase,
    mode: phase === "drift" ? "drift" : "story",
    maxChars: window.maxChars,
    gapSec,
    segmentGapSec: storyRich ? 0 : phase === "onset"
        ? 6
        : phase === "taper"
          ? 10
          : 0,
    targetPreparedAheadSec: phase === "drift" ? 360 : plan.bufferTargetSec,
    maxCostCents: Math.max(0.4, plan.maxCostCents * window.targetSpeechDensity),
    voiceTier: window.voiceTier,
    directive: directiveForPhase(phase, continuationCount, plan.storyDensity),
  };
}

export function targetBufferSec(plan?: SessionPlan, state?: SessionState): number {
  if (!plan) return 90;
  if (state === "Drift") return 360;
  if (plan.storyDensity === "story") {
    if (state === "Taper") return plan.sessionLength === "45m" ? 240 : 300;
    return plan.bufferTargetSec;
  }
  if (state === "Taper") return plan.sessionLength === "45m" ? 150 : 210;
  return plan.bufferTargetSec;
}

function directiveForPhase(
  phase: SessionPhase,
  continuationCount: number,
  storyDensity: StoryDensity,
): string {
  if (phase === "onset") {
    return [
      "同じ声の続きとして、前の場面から自然につなぐ。",
      "急展開を作らず、直前の文や設定を言い直さない。",
      "新しい人物や場所を出さず、同じ小さな場面の感覚だけを進める。",
      storyDensity === "story"
        ? "物語として聞いている感覚が残るよう、同じ場面の細部を少し多めに描写する。"
        : "",
      `continuation_index=${continuationCount}`,
    ].filter(Boolean).join(" ");
  }

  if (phase === "taper") {
    return [
      storyDensity === "story"
        ? "情報量は少し落とすが、物語の連続性と描写の手触りは残す。"
        : "情報量を落とし、短い文と余白を増やす。",
      "出来事を起こさず、感覚だけを少し動かす。",
      "舞台、人物、説明を増やさない。",
      `continuation_index=${continuationCount}`,
    ].join(" ");
  }

  return [
    "とても短い一言だけ。",
    "返事を求めず、環境音と無音に戻す。",
    `continuation_index=${continuationCount}`,
  ].join(" ");
}
