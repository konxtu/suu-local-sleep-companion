import type { AppMode, Preferences, SessionPhase, UserNightState } from "../types";

export type StoryDensity = "sleep" | "story";

export interface ExperienceDecision {
  storyDensity: StoryDensity;
  reason: string;
}

export function decideExperience(input: {
  mode: AppMode;
  nightState: UserNightState;
  sessionLength: Preferences["preferredSessionLength"];
}): ExperienceDecision {
  if (input.mode === "ambient") {
    return { storyDensity: "sleep", reason: "ambient_entry_prioritizes_sound_and_space" };
  }

  if (input.mode === "story") {
    return { storyDensity: "story", reason: "direct_story_entry_prioritizes_narrative_flow" };
  }

  if (input.nightState === "lonely" || input.nightState === "ruminating") {
    return { storyDensity: "story", reason: "emotional_or_ruminative_talk_benefits_from_continuity" };
  }

  return { storyDensity: "sleep", reason: "sleepy_or_tired_talk_prioritizes_downshift" };
}

export function storyRichPassageGap(phase: SessionPhase, continuationCount: number) {
  const patterns: Record<SessionPhase, number[]> = {
    talk: [1.2],
    onset: [0.8, 1.3, 0.6, 1.6, 1],
    taper: [1.8, 2.6, 1.2, 3.1, 2.2],
    drift: [18, 25, 15, 31],
  };
  const values = patterns[phase];
  return values[continuationCount % values.length];
}
