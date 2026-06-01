import type {
  LocalTranscript,
  MemoryCapsule,
  MemoryCapsuleRecord,
  Preferences,
  UsageLedgerEvent,
} from "../types";

const DB_NAME = "suu_local_sleep_v1";
const DB_VERSION = 1;
const PREFERENCES_KEY = "default";

type PreferenceRecord = Preferences & { id: typeof PREFERENCES_KEY };
type StoreName = "transcripts" | "preferences" | "memoryCapsules" | "usageEvents";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains("transcripts")) {
        db.createObjectStore("transcripts", { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains("preferences")) {
        db.createObjectStore("preferences", { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains("memoryCapsules")) {
        db.createObjectStore("memoryCapsules", { keyPath: "capsule.userId" });
      }

      if (!db.objectStoreNames.contains("usageEvents")) {
        const usageStore = db.createObjectStore("usageEvents", { keyPath: "id" });
        usageStore.createIndex("sessionId", "sessionId", { unique: false });
        usageStore.createIndex("kind", "kind", { unique: false });
      }
    };
  });
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

async function withStore<T>(
  storeName: StoreName,
  mode: IDBTransactionMode,
  callback: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();

  try {
    const tx = db.transaction(storeName, mode);
    const result = await requestToPromise(callback(tx.objectStore(storeName)));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return result;
  } finally {
    db.close();
  }
}

async function getAllByIndex<T>(
  storeName: "usageEvents",
  indexName: string,
  value: IDBValidKey,
): Promise<T[]> {
  const db = await openDb();

  try {
    const tx = db.transaction(storeName, "readonly");
    const index = tx.objectStore(storeName).index(indexName);
    const result = await requestToPromise(index.getAll(value) as IDBRequest<T[]>);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return result;
  } finally {
    db.close();
  }
}

async function getAllKeysByIndex(
  storeName: "usageEvents",
  indexName: string,
  value: IDBValidKey,
): Promise<IDBValidKey[]> {
  const db = await openDb();

  try {
    const tx = db.transaction(storeName, "readonly");
    const index = tx.objectStore(storeName).index(indexName);
    const result = await requestToPromise(
      index.getAllKeys(value) as IDBRequest<IDBValidKey[]>,
    );
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return result;
  } finally {
    db.close();
  }
}

export const defaultPreferences: Preferences = {
  locale: "ja",
  voiceTier: "local",
  voiceId: "suu_sleep_female",
  voiceDescription:
    "落ち着いた中性的な声で、近い距離になりすぎず、夜に合う低い音量感でゆっくり自然に読み上げてください。",
  speed: 0.86,
  preferredSessionLength: "45m",
  conversationLimitTurns: 3,
  nightState: "sleepy",
  memoryConsent: false,
};

const supportedVoiceIds = new Set([
  "suu_sleep_female",
  "suu_sleep_neutral",
  "suu_whisper_soft",
  "suu_story_low",
  "suu_custom_saved",
]);

function normalizeVoiceDescription(value: unknown): string {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, 320)
    : defaultPreferences.voiceDescription;
}

function normalizePreferences(preferences: Partial<Preferences>): Preferences {
  return {
    ...defaultPreferences,
    ...preferences,
    voiceTier: "local",
    voiceId: preferences.voiceId && supportedVoiceIds.has(preferences.voiceId)
      ? preferences.voiceId
      : defaultPreferences.voiceId,
    voiceDescription: normalizeVoiceDescription(preferences.voiceDescription),
  };
}

export const localStore = {
  async saveTranscript(transcript: LocalTranscript): Promise<void> {
    await withStore("transcripts", "readwrite", (store) => store.put(transcript));
  },

  async getTranscript(id: string): Promise<LocalTranscript | undefined> {
    return withStore("transcripts", "readonly", (store) => store.get(id));
  },

  async listTranscripts(): Promise<LocalTranscript[]> {
    return withStore("transcripts", "readonly", (store) => store.getAll());
  },

  async deleteTranscript(id: string): Promise<void> {
    await withStore("transcripts", "readwrite", (store) => store.delete(id));
  },

  async deleteAllTranscripts(): Promise<void> {
    await withStore("transcripts", "readwrite", (store) => store.clear());
  },

  async savePreferences(preferences: Preferences): Promise<void> {
    const record: PreferenceRecord = { ...preferences, id: PREFERENCES_KEY };
    await withStore("preferences", "readwrite", (store) => store.put(record));
  },

  async getPreferences(): Promise<Preferences> {
    const record = await withStore<PreferenceRecord | undefined>(
      "preferences",
      "readonly",
      (store) => store.get(PREFERENCES_KEY),
    );
    if (!record) return defaultPreferences;
    const { id: _id, ...preferences } = record;
    return normalizePreferences(preferences);
  },

  async deletePreferences(): Promise<void> {
    await withStore("preferences", "readwrite", (store) => store.delete(PREFERENCES_KEY));
  },

  async saveMemoryCapsuleWithConsent(
    capsule: MemoryCapsule,
    options?: {
      consentScope?: MemoryCapsuleRecord["consentScope"];
      syncedAt?: string;
      syncProvider?: string;
    },
  ): Promise<MemoryCapsuleRecord> {
    const record: MemoryCapsuleRecord = {
      capsule,
      consentGrantedAt: new Date().toISOString(),
      consentScope: options?.consentScope ?? "local_memory_capsule_only",
      transcriptIncluded: false,
      syncedAt: options?.syncedAt,
      syncProvider: options?.syncProvider,
    };
    await withStore("memoryCapsules", "readwrite", (store) => store.put(record));
    return record;
  },

  async getMemoryCapsule(userId: string): Promise<MemoryCapsuleRecord | undefined> {
    return withStore("memoryCapsules", "readonly", (store) => store.get(userId));
  },

  async deleteMemoryCapsule(userId: string): Promise<void> {
    await withStore("memoryCapsules", "readwrite", (store) => store.delete(userId));
  },

  async listMemoryCapsules(): Promise<MemoryCapsuleRecord[]> {
    return withStore("memoryCapsules", "readonly", (store) => store.getAll());
  },

  async deleteAllMemoryCapsules(): Promise<void> {
    await withStore("memoryCapsules", "readwrite", (store) => store.clear());
  },

  async addUsageEvent(event: UsageLedgerEvent): Promise<void> {
    await withStore("usageEvents", "readwrite", (store) => store.put(event));
  },

  async listAllUsageEvents(): Promise<UsageLedgerEvent[]> {
    const events = await withStore<UsageLedgerEvent[]>(
      "usageEvents",
      "readonly",
      (store) => store.getAll(),
    );
    return events.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },

  async listUsageEvents(sessionId: string): Promise<UsageLedgerEvent[]> {
    const events = await getAllByIndex<UsageLedgerEvent>(
      "usageEvents",
      "sessionId",
      sessionId,
    );
    return events.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },

  async deleteUsageEventsForSession(sessionId: string): Promise<void> {
    const keys = await getAllKeysByIndex("usageEvents", "sessionId", sessionId);
    if (!keys.length) return;

    const db = await openDb();

    try {
      const tx = db.transaction("usageEvents", "readwrite");
      const store = tx.objectStore("usageEvents");
      keys.forEach((key) => store.delete(key));
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  },

  async deleteAllUsageEvents(): Promise<void> {
    await withStore("usageEvents", "readwrite", (store) => store.clear());
  },

  async deleteAllLocalData(): Promise<void> {
    await Promise.all([
      this.deletePreferences(),
      this.deleteAllTranscripts(),
      this.deleteAllMemoryCapsules(),
      this.deleteAllUsageEvents(),
    ]);
  },

  async exportLocalArchive(): Promise<{
    exportedAt: string;
    preferences: Preferences;
    transcripts: LocalTranscript[];
    memoryCapsules: MemoryCapsuleRecord[];
    usageEvents: UsageLedgerEvent[];
  }> {
    const [preferences, transcripts, memoryCapsules, usageEvents] = await Promise.all([
      this.getPreferences(),
      this.listTranscripts(),
      this.listMemoryCapsules(),
      this.listAllUsageEvents(),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      preferences,
      transcripts,
      memoryCapsules,
      usageEvents,
    };
  },
};
