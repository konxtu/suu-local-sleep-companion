import { localStore } from "../storage/indexedDb";
import { createId } from "../utils/id";
import type {
  UsageLedger,
  UsageLedgerEvent,
  UsageLedgerEventInput,
  UsageSummary,
} from "../types";

function emptySummary(sessionId: string): UsageSummary {
  return {
    sessionId,
    textEvents: 0,
    ttsEvents: 0,
    fallbackEvents: 0,
    playbackEvents: 0,
    memoryEvents: 0,
    estimatedCostCents: 0,
    actualCostCents: 0,
    totalAudioDurationSec: 0,
  };
}

export class MockUsageEndpoint {
  async postEvent(input: UsageLedgerEventInput): Promise<UsageLedgerEvent> {
    const event: UsageLedgerEvent = {
      ...input,
      id: input.id ?? createId("usage"),
      createdAt: input.createdAt ?? new Date().toISOString(),
    };
    await localStore.addUsageEvent(event);
    return event;
  }

  async getSummary(sessionId: string): Promise<UsageSummary> {
    const events = await localStore.listUsageEvents(sessionId);
    return events.reduce((summary, event) => {
      if (event.kind === "text_generated") summary.textEvents += 1;
      if (event.kind === "tts_synthesized") summary.ttsEvents += 1;
      if (event.kind === "tts_fallback") summary.fallbackEvents += 1;
      if (event.kind.startsWith("playback")) summary.playbackEvents += 1;
      if (event.kind === "memory_consent_saved") summary.memoryEvents += 1;

      summary.estimatedCostCents += event.estimatedCostCents;
      summary.actualCostCents += event.actualCostCents;
      summary.totalAudioDurationSec += event.durationSec ?? 0;
      return summary;
    }, emptySummary(sessionId));
  }

  async listEvents(sessionId: string): Promise<UsageLedgerEvent[]> {
    return localStore.listUsageEvents(sessionId);
  }
}

export class MockUsageLedger implements UsageLedger {
  constructor(private readonly endpoint = new MockUsageEndpoint()) {}

  record(event: UsageLedgerEventInput): Promise<UsageLedgerEvent> {
    return this.endpoint.postEvent(event);
  }

  summarize(sessionId: string): Promise<UsageSummary> {
    return this.endpoint.getSummary(sessionId);
  }

  list(sessionId: string): Promise<UsageLedgerEvent[]> {
    return this.endpoint.listEvents(sessionId);
  }
}
