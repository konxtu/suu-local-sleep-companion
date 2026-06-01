import type { AppMode, SessionState } from "../types";

export const stateOrder: SessionState[] = [
  "Idle",
  "Preflight",
  "OpeningTalk",
  "StoryOnset",
  "Taper",
  "Drift",
  "Ending",
  "MorningSummary",
];

export const allowedTransitions: Record<SessionState, SessionState[]> = {
  Idle: ["Preflight"],
  Preflight: ["OpeningTalk", "StoryOnset", "Drift", "Ending"],
  OpeningTalk: ["StoryOnset", "Ending"],
  StoryOnset: ["Taper", "Ending"],
  Taper: ["Drift", "Ending"],
  Drift: ["Ending", "MorningSummary"],
  Ending: ["MorningSummary", "Idle"],
  MorningSummary: ["Idle", "Preflight"],
};

export function canTransition(from: SessionState, to: SessionState): boolean {
  return allowedTransitions[from].includes(to);
}

export function initialActiveStateForMode(mode: AppMode): SessionState {
  if (mode === "talk") return "OpeningTalk";
  if (mode === "story") return "StoryOnset";
  return "Drift";
}

export function stateLabel(state: SessionState): string {
  const labels: Record<SessionState, string> = {
    Idle: "Idle",
    Preflight: "Preflight",
    OpeningTalk: "OpeningTalk",
    StoryOnset: "StoryOnset",
    Taper: "Taper",
    Drift: "Drift",
    Ending: "Ending",
    MorningSummary: "MorningSummary",
  };
  return labels[state];
}
