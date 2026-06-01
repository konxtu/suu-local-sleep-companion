export type VoiceTier = "local" | "sleep" | "premium" | "performance";
export type SessionPhase = "talk" | "onset" | "taper" | "drift";
export type AppMode = "talk" | "story" | "ambient";
export type UserNightState = "tired" | "lonely" | "ruminating" | "sleepy";
export type Locale = "ja" | "en";

export type SessionState =
  | "Idle"
  | "Preflight"
  | "OpeningTalk"
  | "StoryOnset"
  | "Taper"
  | "Drift"
  | "Ending"
  | "MorningSummary";

export type AudioQueueItem =
  | {
      type: "speech";
      text: string;
      audioUrl: string;
      audioBytes?: ArrayBuffer;
      durationSec: number;
      phase: SessionPhase;
    }
  | { type: "silence"; durationSec: number; phase: SessionPhase }
  | {
      type: "ambient";
      audioUrl: string;
      durationSec: number;
      loop?: boolean;
      phase: SessionPhase;
    };

export interface TTSProvider {
  synthesize(input: {
    text: string;
    locale: Locale;
    voiceTier: VoiceTier;
    voiceId: string;
    voiceDescription: string;
    speed: number;
    phase: SessionPhase;
    maxCostCents: number;
  }): Promise<{
    audioUrl?: string;
    audioBytes?: ArrayBuffer;
    estimatedDurationSec: number;
    actualCostCents: number;
    provider: string;
    cacheKey?: string;
  }>;
}

export interface TextProvider {
  generate(input: {
    locale: Locale;
    mode: "talk" | "story" | "drift";
    userState?: UserNightState;
    activeDirective: string;
    recentTail: string;
    compactState: string;
    memoryCapsule?: MemoryCapsule;
    safetyRules: string[];
    maxChars: number;
  }): Promise<{
    text: string;
    updatedCompactState?: string;
    riskFlags: string[];
    tokenCostCents: number;
    provider?: string;
  }>;
}

export interface MemoryCapsule {
  userId: string;
  locale: Locale;
  preferredEntry: "brief_empathy" | "direct_story" | "ambient_first";
  avoid: string[];
  sleepyMotifs: string[];
  preferredVoiceId?: string;
  preferredSessionLength: "45m" | "90m" | "morning";
  conversationLimitTurns: number;
  lastStoryState?: string;
  updatedAt: string;
}

export type UsageEventKind =
  | "text_generated"
  | "tts_synthesized"
  | "tts_fallback"
  | "budget_reserved"
  | "playback_started"
  | "playback_error"
  | "playback_item_completed"
  | "session_state_changed"
  | "memory_consent_saved"
  | "safety_blocked";

export interface UsageLedgerEvent {
  id: string;
  sessionId: string;
  kind: UsageEventKind;
  phase?: SessionPhase;
  sessionState?: SessionState;
  provider?: string;
  estimatedCostCents: number;
  actualCostCents: number;
  durationSec?: number;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type UsageLedgerEventInput = Omit<UsageLedgerEvent, "id" | "createdAt"> &
  Partial<Pick<UsageLedgerEvent, "id" | "createdAt">>;

export interface UsageSummary {
  sessionId: string;
  textEvents: number;
  ttsEvents: number;
  fallbackEvents: number;
  playbackEvents: number;
  memoryEvents: number;
  estimatedCostCents: number;
  actualCostCents: number;
  totalAudioDurationSec: number;
}

export interface UsageLedger {
  record(event: UsageLedgerEventInput): Promise<UsageLedgerEvent>;
  summarize(sessionId: string): Promise<UsageSummary>;
  list(sessionId: string): Promise<UsageLedgerEvent[]>;
}

export type TranscriptRole = "user" | "assistant" | "system";

export interface TranscriptEntry {
  id: string;
  role: TranscriptRole;
  text: string;
  phase: SessionPhase;
  createdAt: string;
  riskFlags?: string[];
}

export interface LocalTranscript {
  id: string;
  mode: AppMode;
  nightState: UserNightState;
  locale: Locale;
  createdAt: string;
  updatedAt: string;
  compactState: string;
  entries: TranscriptEntry[];
}

export interface Preferences {
  locale: Locale;
  voiceTier: VoiceTier;
  voiceId: string;
  voiceDescription: string;
  speed: number;
  preferredSessionLength: "45m" | "90m" | "morning";
  conversationLimitTurns: number;
  nightState: UserNightState;
  memoryConsent: boolean;
}

export interface MemoryCapsuleRecord {
  capsule: MemoryCapsule;
  consentGrantedAt: string;
  consentScope: "local_memory_capsule_only" | "cloud_memory_capsule_only";
  transcriptIncluded: false;
  syncedAt?: string;
  syncProvider?: string;
}
