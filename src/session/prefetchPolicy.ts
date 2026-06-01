import type { AudioQueueItem, SessionPhase, SessionState } from "../types";
import { targetBufferSec, type SessionPlan } from "./sessionPlanner";

export interface PlaybackBufferSnapshot {
  isPlaying: boolean;
  currentIndex: number;
  currentStartedAtMs?: number;
  nowMs: number;
}

export interface PrefetchDecision {
  shouldPrepare: boolean;
  remainingSec: number;
  targetSec: number;
  maxPreparedAheadSec: number;
  reason:
    | "below_target"
    | "empty_queue"
    | "over_prepared"
    | "enough_prepared";
}

export interface TtsFailureBridgeInput {
  phase: SessionPhase;
  remainingSec: number;
  targetSec: number;
  maxPreparedAheadSec: number;
}

export interface TtsFailureRetryInput {
  phase: SessionPhase;
  bridgeSec: number;
}

const ttsFailureBridgeCapSec: Record<SessionPhase, number> = {
  talk: 45,
  onset: 75,
  taper: 90,
  drift: 150,
};

function playbackElapsedSec(snapshot: PlaybackBufferSnapshot) {
  if (!snapshot.isPlaying || !snapshot.currentStartedAtMs) return 0;
  return Math.max(0, (snapshot.nowMs - snapshot.currentStartedAtMs) / 1000);
}

export function remainingPreparedAudioSec(
  queue: AudioQueueItem[],
  snapshot: PlaybackBufferSnapshot,
) {
  if (!queue.length) return 0;
  const currentIndex = Math.min(Math.max(0, snapshot.currentIndex), queue.length);
  const remaining = queue
    .slice(currentIndex)
    .reduce((total, item) => total + item.durationSec, 0);
  const current = queue[currentIndex];
  if (!current) return remaining;
  return Math.max(0, remaining - Math.min(current.durationSec, playbackElapsedSec(snapshot)));
}

export function maxPreparedAheadSec(plan?: SessionPlan, state?: SessionState) {
  const target = targetBufferSec(plan, state);
  if (!plan) return 180;
  const slack = plan.storyDensity === "story" ? 120 : 75;
  const phaseCap = state === "Drift" ? 720 : plan.storyDensity === "story" ? 420 : 300;
  return Math.min(phaseCap, Math.ceil(target * 1.5 + slack));
}

export function latencyAwareTargetBufferSec(input: {
  plan?: SessionPlan;
  state?: SessionState;
  observedBuildSec?: number;
}) {
  const baseTarget = targetBufferSec(input.plan, input.state);
  const latencyLead = input.observedBuildSec
    ? Math.ceil(input.observedBuildSec * 2.5 + 30)
    : 0;
  return Math.min(
    maxPreparedAheadSec(input.plan, input.state),
    Math.max(baseTarget, latencyLead),
  );
}

export function decidePrefetch(input: {
  queue: AudioQueueItem[];
  snapshot: PlaybackBufferSnapshot;
  plan?: SessionPlan;
  state?: SessionState;
  observedBuildSec?: number;
}): PrefetchDecision {
  const remainingSec = remainingPreparedAudioSec(input.queue, input.snapshot);
  const targetSec = latencyAwareTargetBufferSec({
    plan: input.plan,
    state: input.state,
    observedBuildSec: input.observedBuildSec,
  });
  const maxPrepared = maxPreparedAheadSec(input.plan, input.state);

  if (!input.queue.length) {
    return {
      shouldPrepare: true,
      remainingSec,
      targetSec,
      maxPreparedAheadSec: maxPrepared,
      reason: "empty_queue",
    };
  }

  if (remainingSec >= maxPrepared) {
    return {
      shouldPrepare: false,
      remainingSec,
      targetSec,
      maxPreparedAheadSec: maxPrepared,
      reason: "over_prepared",
    };
  }

  if (remainingSec < targetSec) {
    return {
      shouldPrepare: true,
      remainingSec,
      targetSec,
      maxPreparedAheadSec: maxPrepared,
      reason: "below_target",
    };
  }

  return {
    shouldPrepare: false,
    remainingSec,
    targetSec,
    maxPreparedAheadSec: maxPrepared,
    reason: "enough_prepared",
  };
}

export function prefetchTtsFailureBridgeSilenceSec(input: TtsFailureBridgeInput) {
  const remainingSec = Math.max(0, input.remainingSec);
  const targetSec = Math.max(0, input.targetSec);
  const maxPreparedAhead = Math.max(0, input.maxPreparedAheadSec);
  if (remainingSec >= targetSec || remainingSec >= maxPreparedAhead) return 0;

  const targetDeficit = targetSec - remainingSec;
  const availableHeadroom = maxPreparedAhead - remainingSec;
  return Math.max(0, Math.min(targetDeficit, availableHeadroom, ttsFailureBridgeCapSec[input.phase]));
}

export function prefetchTtsFailureRetryDelayMs(input: TtsFailureRetryInput) {
  const bridgeMs = Math.max(0, input.bridgeSec) * 1000;
  const minDelayMs = input.phase === "drift" ? 30_000 : 20_000;
  const maxDelayMs = input.phase === "drift" ? 120_000 : 60_000;
  return Math.round(Math.min(maxDelayMs, Math.max(minDelayMs, bridgeMs * 0.65)));
}
