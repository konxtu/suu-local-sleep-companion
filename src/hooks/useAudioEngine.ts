import { useCallback, useEffect, useRef, useState } from "react";
import { releaseAudioQueueItems } from "../session/audioQueue";
import type { AudioQueueItem, Locale, SessionPhase, UsageLedger } from "../types";

interface AudioEngineInput {
  sessionId?: string;
  queue: AudioQueueItem[];
  usageLedger: UsageLedger;
  keepAlive?: boolean;
  locale?: Locale;
}

export interface AudioEngineSnapshot {
  isPlaying: boolean;
  isBuffering: boolean;
  currentIndex: number;
  currentItem?: AudioQueueItem;
  currentPhase?: SessionPhase;
  currentStartedAtMs?: number;
}

export interface StopOptions {
  fadeOutMs?: number;
}

const EMPTY_SNAPSHOT: AudioEngineSnapshot = {
  isPlaying: false,
  isBuffering: false,
  currentIndex: 0,
};

const SILENT_UNLOCK_AUDIO_URL =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAA==";

export function useAudioEngine({
  sessionId,
  queue,
  usageLedger,
  keepAlive = false,
  locale = "ja",
}: AudioEngineInput) {
  const [snapshot, setSnapshot] = useState<AudioEngineSnapshot>(EMPTY_SNAPSHOT);
  const timerRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const ambientSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const ambientGainRef = useRef<GainNode | null>(null);
  const silenceSourceRef = useRef<AudioScheduledSourceNode | null>(null);
  const silenceGainRef = useRef<GainNode | null>(null);
  const silenceRunIdRef = useRef(0);
  const speechSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const speechGainRef = useRef<GainNode | null>(null);
  const speechRunIdRef = useRef(0);
  const speechAudioRef = useRef<HTMLAudioElement | null>(null);
  const unlockAudioRef = useRef<HTMLAudioElement | null>(null);
  const browserSpeechRunIdRef = useRef(0);
  const browserSpeechUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const activePlaybackKeyRef = useRef<string | null>(null);
  const queueRef = useRef(queue);
  const indexRef = useRef(0);
  const playingRef = useRef(false);
  const keepAliveRef = useRef(keepAlive);

  const currentSnapshot = useCallback(
    (
      item: AudioQueueItem | undefined,
      isBuffering = false,
      phase = item?.phase,
    ): AudioEngineSnapshot => ({
      isPlaying: true,
      isBuffering,
      currentIndex: indexRef.current,
      currentItem: item,
      currentPhase: phase,
      currentStartedAtMs: item ? Date.now() : undefined,
    }),
    [],
  );

  useEffect(() => {
    queueRef.current = queue;
    setSnapshot((current) => {
      const nextItem = queue[indexRef.current];
      const becameReady = current.isPlaying && !current.currentItem && Boolean(nextItem);
      return {
        ...current,
        currentIndex: indexRef.current,
        currentItem: nextItem,
        currentPhase: nextItem?.phase,
        currentStartedAtMs: becameReady ? Date.now() : current.currentStartedAtMs,
        isBuffering: current.isPlaying && !nextItem,
      };
    });
  }, [queue]);

  useEffect(() => {
    keepAliveRef.current = keepAlive;
  }, [keepAlive]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const ensureAudioContext = useCallback(async () => {
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return null;

    if (audioContextRef.current?.state === "closed") {
      audioContextRef.current = null;
    }

    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContextCtor();
    }

    if (audioContextRef.current.state === "suspended") {
      try {
        await audioContextRef.current.resume();
      } catch {
        audioContextRef.current = new AudioContextCtor();
        if (audioContextRef.current.state === "suspended") {
          await audioContextRef.current.resume();
        }
      }
    }

    return audioContextRef.current;
  }, []);

  const cleanupHtmlAudioElement = useCallback((audioElement: HTMLAudioElement | null) => {
    if (!audioElement) return;

    audioElement.onloadedmetadata = null;
    audioElement.onended = null;
    audioElement.onerror = null;
    audioElement.onabort = null;
    audioElement.onstalled = null;

    try {
      audioElement.pause();
    } catch {
      // Some mobile browsers throw if media teardown races with navigation.
    }

    try {
      audioElement.removeAttribute("src");
      audioElement.load();
    } catch {
      // Best-effort cleanup; stale listeners are already detached above.
    }
  }, []);

  const primeHtmlAudioUnlock = useCallback(async () => {
    let unlockAudio = unlockAudioRef.current;
    if (!unlockAudio) {
      unlockAudio = new Audio(SILENT_UNLOCK_AUDIO_URL);
      unlockAudioRef.current = unlockAudio;
      unlockAudio.setAttribute("playsinline", "true");
      unlockAudio.preload = "auto";
      unlockAudio.muted = true;
      unlockAudio.volume = 0;
    }

    try {
      unlockAudio.currentTime = 0;
      await unlockAudio.play();
      unlockAudio.pause();
      unlockAudio.currentTime = 0;
    } catch {
      // A later explicit tap can unlock HTMLAudioElement playback on iOS/Safari.
    }
  }, []);

  const unlockPlaybackPrimitives = useCallback(async () => {
    const htmlUnlock = primeHtmlAudioUnlock();
    const contextUnlock = (async () => {
      const context = await ensureAudioContext();
      if (!context || context.state === "closed") return;

      try {
        const source = context.createBufferSource();
        const gain = context.createGain();
        source.buffer = context.createBuffer(1, 1, context.sampleRate);
        gain.gain.value = 0;
        source.connect(gain);
        gain.connect(context.destination);
        source.start();
        source.stop(context.currentTime + 0.01);
      } catch {
        // The real item playback path will report actionable playback errors.
      }
    })();

    if ("speechSynthesis" in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }

    await Promise.allSettled([htmlUnlock, contextUnlock]);
  }, [ensureAudioContext, primeHtmlAudioUnlock]);

  const resumePlaybackPrimitives = useCallback(async () => {
    if (audioContextRef.current?.state === "suspended") {
      try {
        await audioContextRef.current.resume();
      } catch {
        // A later user gesture can unlock the context on iOS/Safari.
      }
    }

    if (speechAudioRef.current?.paused && !speechAudioRef.current.ended) {
      try {
        await speechAudioRef.current.play();
      } catch {
        // Keep the queue alive; the current item watchdog/fallback handles failures.
      }
    }

    if ("speechSynthesis" in window && window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
  }, []);

  const stopAmbient = useCallback(() => {
    try {
      ambientSourceRef.current?.stop();
    } catch {
      // The source may already have ended.
    }
    ambientSourceRef.current?.disconnect();
    ambientGainRef.current?.disconnect();
    ambientSourceRef.current = null;
    ambientGainRef.current = null;
  }, []);

  const stopBrowserSpeech = useCallback(() => {
    browserSpeechRunIdRef.current += 1;
    const utterance = browserSpeechUtteranceRef.current;
    if (utterance) {
      utterance.onend = null;
      utterance.onerror = null;
      browserSpeechUtteranceRef.current = null;
    }

    if ("speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Browser speech cancellation can race with page lifecycle events.
      }
    }
  }, []);

  const stopSpeechAudio = useCallback(() => {
    speechRunIdRef.current += 1;
    activePlaybackKeyRef.current = null;
    try {
      speechSourceRef.current?.stop();
    } catch {
      // The source may already have ended.
    }
    speechSourceRef.current?.disconnect();
    speechGainRef.current?.disconnect();
    speechSourceRef.current = null;
    speechGainRef.current = null;
    const audioElement = speechAudioRef.current;
    speechAudioRef.current = null;
    cleanupHtmlAudioElement(audioElement);
    stopBrowserSpeech();
  }, [cleanupHtmlAudioElement, stopBrowserSpeech]);

  const stopSilence = useCallback(() => {
    silenceRunIdRef.current += 1;
    activePlaybackKeyRef.current = null;
    try {
      silenceSourceRef.current?.stop();
    } catch {
      // The source may already have ended.
    }
    silenceSourceRef.current?.disconnect();
    silenceGainRef.current?.disconnect();
    silenceSourceRef.current = null;
    silenceGainRef.current = null;
  }, []);

  const startAmbient = useCallback(async () => {
    const context = await ensureAudioContext();
    if (!context || ambientSourceRef.current) return;

    const bufferSize = context.sampleRate * 2;
    const buffer = context.createBuffer(1, bufferSize, context.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;

    for (let i = 0; i < bufferSize; i += 1) {
      last = (last + Math.random() * 2 - 1) / 2;
      data[i] = last * 0.18;
    }

    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const gain = context.createGain();

    source.buffer = buffer;
    source.loop = true;
    filter.type = "lowpass";
    filter.frequency.value = 520;
    gain.gain.value = 0.095;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    source.start();

    ambientSourceRef.current = source;
    ambientGainRef.current = gain;
  }, [ensureAudioContext]);

  const startAudioBackedSilence = useCallback(
    async (item: AudioQueueItem, onEnded: () => void) => {
      const runId = silenceRunIdRef.current + 1;
      silenceRunIdRef.current = runId;
      const context = await ensureAudioContext();
      if (!context) {
        timerRef.current = window.setTimeout(onEnded, item.durationSec * 1000);
        return;
      }

      const durationSec = Math.max(0.1, item.durationSec);
      const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * durationSec), context.sampleRate);
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      gain.gain.setValueAtTime(0, context.currentTime);
      source.connect(gain);
      gain.connect(context.destination);
      source.onended = () => {
        if (runId !== silenceRunIdRef.current) return;
        silenceSourceRef.current = null;
        silenceGainRef.current = null;
        onEnded();
      };

      silenceSourceRef.current = source;
      silenceGainRef.current = gain;
      source.start();
      source.stop(context.currentTime + durationSec);
    },
    [ensureAudioContext],
  );

  const recordPlaybackError = useCallback(
    async (item: AudioQueueItem, reason: string) => {
      if (!sessionId) return;
      await usageLedger.record({
        sessionId,
        kind: "playback_error",
        phase: item.phase,
        provider: item.type === "speech" ? item.audioUrl : item.type,
        estimatedCostCents: 0,
        actualCostCents: 0,
        durationSec: item.durationSec,
        metadata: { reason },
      });
    },
    [sessionId, usageLedger],
  );

  const decodeAudioBuffer = useCallback((context: AudioContext, data: ArrayBuffer) => {
    return new Promise<AudioBuffer>((resolve, reject) => {
      const copiedData = data.slice(0);
      const decodePromise = context.decodeAudioData(copiedData, resolve, reject);
      decodePromise?.then(resolve, reject);
    });
  }, []);

  const waitForPreparedQueue = useCallback(
    async function wait(phase: SessionPhase) {
      if (!playingRef.current || !keepAliveRef.current) return;

      const next = queueRef.current[indexRef.current];
      if (next) {
        clearTimer();
        stopSilence();
        setSnapshot(currentSnapshot(next));
        return;
      }

      setSnapshot((current) => ({
        ...current,
        isPlaying: true,
        isBuffering: true,
        currentIndex: indexRef.current,
        currentItem: undefined,
        currentPhase: phase,
      }));

      await startAudioBackedSilence({ type: "silence", durationSec: 90, phase }, () => {
        const lateNext = queueRef.current[indexRef.current];
        if (lateNext && playingRef.current) {
          setSnapshot(currentSnapshot(lateNext));
          return;
        }

        if (playingRef.current && keepAliveRef.current) {
          void wait(phase);
          return;
        }

        playingRef.current = false;
        stopAmbient();
        stopSpeechAudio();
        setSnapshot((current) => ({
          ...current,
          isPlaying: false,
          isBuffering: false,
          currentIndex: indexRef.current,
          currentItem: undefined,
          currentPhase: undefined,
        }));
      });
    },
    [
      clearTimer,
      currentSnapshot,
      startAudioBackedSilence,
      stopAmbient,
      stopSilence,
      stopSpeechAudio,
    ],
  );

  const advance = useCallback(
    async (completed?: AudioQueueItem) => {
      activePlaybackKeyRef.current = null;
      if (completed && sessionId) {
        await usageLedger.record({
          sessionId,
          kind: "playback_item_completed",
          phase: completed.phase,
          provider: completed.type === "speech" ? completed.audioUrl : completed.type,
          estimatedCostCents: 0,
          actualCostCents: 0,
          durationSec: completed.durationSec,
        });
      }

      indexRef.current += 1;
      const next = queueRef.current[indexRef.current];

      if (!next) {
        stopSpeechAudio();

        if (playingRef.current && keepAliveRef.current) {
          await waitForPreparedQueue(completed?.phase ?? "drift");
          return;
        }

        playingRef.current = false;
        stopAmbient();
        setSnapshot((current) => ({
          ...current,
          isPlaying: false,
          isBuffering: false,
          currentIndex: indexRef.current,
          currentItem: undefined,
          currentPhase: undefined,
        }));
        return;
      }

      setSnapshot({
        isPlaying: true,
        isBuffering: false,
        currentIndex: indexRef.current,
        currentItem: next,
        currentPhase: next.phase,
        currentStartedAtMs: Date.now(),
      });
    },
    [currentSnapshot, sessionId, stopAmbient, stopSpeechAudio, usageLedger, waitForPreparedQueue],
  );

  const playCurrent = useCallback(async () => {
    const item = queueRef.current[indexRef.current];
    if (!item || !playingRef.current) return;

    const playbackKey = [
      indexRef.current,
      item.type,
      item.type === "speech" || item.type === "ambient" ? item.audioUrl : "silence",
      item.durationSec,
    ].join(":");
    if (activePlaybackKeyRef.current === playbackKey) return;
    activePlaybackKeyRef.current = playbackKey;

    clearTimer();
    stopSpeechAudio();
    stopSilence();
    activePlaybackKeyRef.current = playbackKey;

    if (item.type === "ambient") {
      await startAmbient();
      timerRef.current = window.setTimeout(
        () => void advance(item),
        item.loop ? 250 : item.durationSec * 1000,
      );
      return;
    }

    if (item.type === "silence") {
      await startAudioBackedSilence(item, () => void advance(item));
      return;
    }

    if (
      item.audioUrl &&
      !item.audioUrl.startsWith("browser-speech://") &&
      !item.audioUrl.startsWith("mock-tts://")
    ) {
      const context = await ensureAudioContext();
      if (context) {
        const runId = speechRunIdRef.current + 1;
        speechRunIdRef.current = runId;
        let finished = false;
        const finish = () => {
          if (finished || runId !== speechRunIdRef.current) return;
          finished = true;
          speechSourceRef.current = null;
          speechGainRef.current = null;
          clearTimer();
          void advance(item);
        };
        const failForward = (reason: string) => {
          if (finished || runId !== speechRunIdRef.current) return;
          finished = true;
          clearTimer();
          void recordPlaybackError(item, reason);
          timerRef.current = window.setTimeout(
            () => void advance(item),
            Math.min(item.durationSec, 4) * 1000,
          );
        };

        try {
          const audioData = item.audioBytes
            ? item.audioBytes.slice(0)
            : await fetch(item.audioUrl).then((response) => {
                if (!response.ok) {
                  throw new Error(`speech_fetch_${response.status}`);
                }
                return response.arrayBuffer();
              });
          const audioBuffer = await decodeAudioBuffer(context, audioData);
          if (!playingRef.current || runId !== speechRunIdRef.current) {
            activePlaybackKeyRef.current = null;
            return;
          }

          const source = context.createBufferSource();
          const gain = context.createGain();
          source.buffer = audioBuffer;
          source.playbackRate.value = 0.96;
          gain.gain.value = 0.95;
          source.connect(gain);
          gain.connect(context.destination);
          source.onended = finish;
          speechSourceRef.current = source;
          speechGainRef.current = gain;
          clearTimer();
          timerRef.current = window.setTimeout(
            () => failForward("webaudio_speech_watchdog_timeout"),
            Math.max(12, audioBuffer.duration + 6, item.durationSec + 10) * 1000,
          );
          if (context.state === "suspended") {
            await context.resume();
          }
          source.start();
          return;
        } catch (error) {
          if (activePlaybackKeyRef.current !== playbackKey) return;
          void recordPlaybackError(
            item,
            error instanceof Error ? `webaudio_speech_error:${error.message}` : "webaudio_speech_error",
          );
          speechSourceRef.current = null;
          speechGainRef.current = null;
        }
      }

      const audioElement = new Audio(item.audioUrl);
      const runId = speechRunIdRef.current + 1;
      speechRunIdRef.current = runId;
      let finished = false;
      const cleanupElement = () => {
        if (speechAudioRef.current === audioElement) {
          speechAudioRef.current = null;
        }
        cleanupHtmlAudioElement(audioElement);
      };
      const finish = () => {
        if (finished || runId !== speechRunIdRef.current || speechAudioRef.current !== audioElement) return;
        finished = true;
        clearTimer();
        cleanupElement();
        void advance(item);
      };
      const failForward = (reason: string) => {
        if (finished || runId !== speechRunIdRef.current || speechAudioRef.current !== audioElement) return;
        finished = true;
        clearTimer();
        cleanupElement();
        void recordPlaybackError(item, reason);
        timerRef.current = window.setTimeout(
          () => void advance(item),
          Math.min(item.durationSec, 4) * 1000,
        );
      };
      const armWatchdog = (seconds: number) => {
        if (finished || runId !== speechRunIdRef.current || speechAudioRef.current !== audioElement) return;
        clearTimer();
        timerRef.current = window.setTimeout(
          () => failForward("speech_watchdog_timeout"),
          Math.max(12, seconds) * 1000,
        );
      };

      speechAudioRef.current = audioElement;
      audioElement.setAttribute("playsinline", "true");
      audioElement.preload = "auto";
      audioElement.volume = 0.72;
      audioElement.playbackRate = 0.96;
      audioElement.onloadedmetadata = () => {
        const metadataDuration = Number.isFinite(audioElement.duration) ? audioElement.duration : 0;
        armWatchdog(Math.max(metadataDuration + 6, item.durationSec + 10));
      };
      audioElement.onended = finish;
      audioElement.onerror = () => failForward("html_audio_error");
      audioElement.onabort = () => failForward("html_audio_abort");
      audioElement.onstalled = () => armWatchdog(10);
      armWatchdog(item.durationSec + 14);

      try {
        await audioElement.play();
        return;
      } catch (error) {
        void recordPlaybackError(
          item,
          error instanceof Error ? `html_audio_play_error:${error.message}` : "html_audio_play_error",
        );
        clearTimer();
        stopSpeechAudio();
      }
    }

    const browserVoiceFallback = import.meta.env.VITE_TTS_BROWSER_FALLBACK === "1";
    const speechSynthesisApi = browserVoiceFallback ? window.speechSynthesis : undefined;
    if (speechSynthesisApi) {
      const runId = browserSpeechRunIdRef.current + 1;
      browserSpeechRunIdRef.current = runId;
      let finished = false;
      const finishBrowserSpeech = () => {
        if (finished || runId !== browserSpeechRunIdRef.current) return;
        finished = true;
        browserSpeechUtteranceRef.current = null;
        clearTimer();
        void advance(item);
      };
      const failBrowserSpeech = () => {
        if (finished || runId !== browserSpeechRunIdRef.current) return;
        finished = true;
        browserSpeechUtteranceRef.current = null;
        clearTimer();
        void recordPlaybackError(item, "browser_speech_error");
        timerRef.current = window.setTimeout(
          () => void advance(item),
          Math.min(item.durationSec, 4) * 1000,
        );
      };
      speechSynthesisApi.cancel();
      const utterance = new SpeechSynthesisUtterance(item.text);
      browserSpeechUtteranceRef.current = utterance;
      utterance.lang = locale === "en" ? "en-US" : "ja-JP";
      utterance.rate = 0.82;
      utterance.pitch = 0.86;
      utterance.volume = 0.72;
      utterance.onend = finishBrowserSpeech;
      utterance.onerror = failBrowserSpeech;
      clearTimer();
      timerRef.current = window.setTimeout(
        () => failBrowserSpeech(),
        Math.max(12, item.durationSec + 8) * 1000,
      );
      speechSynthesisApi.speak(utterance);
      return;
    }

    await recordPlaybackError(item, "speech_unplayable");

    await startAudioBackedSilence(item, () => void advance(item));
  }, [
    advance,
    clearTimer,
    cleanupHtmlAudioElement,
    decodeAudioBuffer,
    ensureAudioContext,
    locale,
    recordPlaybackError,
    startAmbient,
    startAudioBackedSilence,
    stopSilence,
    stopSpeechAudio,
  ]);

  useEffect(() => {
    if (snapshot.isPlaying) {
      void playCurrent();
    }
  }, [playCurrent, snapshot.currentIndex, snapshot.currentItem, snapshot.isPlaying]);

  const play = useCallback(async () => {
    if (!queueRef.current.length && !keepAliveRef.current) return;
    const unlockPromise = unlockPlaybackPrimitives();
    if (playingRef.current) {
      await unlockPromise;
      await resumePlaybackPrimitives();
      return;
    }
    playingRef.current = true;
    const item = queueRef.current[indexRef.current];

    if (sessionId) {
      void usageLedger.record({
        sessionId,
        kind: "playback_started",
        phase: item?.phase,
        estimatedCostCents: 0,
        actualCostCents: 0,
      });
    }

    if (!item) {
      const waitingPhase = snapshot.currentPhase ?? queueRef.current[queueRef.current.length - 1]?.phase ?? "drift";
      setSnapshot((current) => ({
        ...current,
        isPlaying: true,
        isBuffering: true,
        currentIndex: indexRef.current,
        currentItem: undefined,
        currentPhase: waitingPhase,
      }));

      if (keepAliveRef.current) {
        void waitForPreparedQueue(waitingPhase);
        void unlockPromise;
        return;
      }

      playingRef.current = false;
      setSnapshot((current) => ({ ...current, isPlaying: false, isBuffering: false }));
      void unlockPromise;
      return;
    }

    setSnapshot({
      isPlaying: true,
      isBuffering: false,
      currentIndex: indexRef.current,
      currentItem: item,
      currentPhase: item.phase,
      currentStartedAtMs: Date.now(),
    });
    void playCurrent();
    void unlockPromise;
  }, [
    playCurrent,
    resumePlaybackPrimitives,
    sessionId,
    snapshot.currentPhase,
    unlockPlaybackPrimitives,
    usageLedger,
    waitForPreparedQueue,
  ]);

  useEffect(() => {
    const resumeIfNeeded = () => {
      if (!playingRef.current) return;
      void resumePlaybackPrimitives();
    };
    const onVisibilityChange = () => {
      if (!document.hidden) resumeIfNeeded();
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pageshow", resumeIfNeeded);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pageshow", resumeIfNeeded);
    };
  }, [resumePlaybackPrimitives]);

  const pause = useCallback(() => {
    clearTimer();
    stopSpeechAudio();
    stopSilence();
    stopAmbient();
    playingRef.current = false;
    setSnapshot((current) => ({ ...current, isPlaying: false, isBuffering: false }));
  }, [clearTimer, stopAmbient, stopSilence, stopSpeechAudio]);

  const stop = useCallback((options?: StopOptions) => {
    const fadeOutMs = Math.max(0, options?.fadeOutMs ?? 0);
    const finishStop = () => {
      pause();
      stopAmbient();
      releaseAudioQueueItems(queueRef.current);
      queueRef.current = [];
      indexRef.current = 0;
      setSnapshot(EMPTY_SNAPSHOT);
    };

    if (fadeOutMs <= 0 || !playingRef.current) {
      finishStop();
      return;
    }

    clearTimer();
    playingRef.current = false;
    speechRunIdRef.current += 1;
    silenceRunIdRef.current += 1;
    stopBrowserSpeech();

    const context = audioContextRef.current;
    const fadeEndTime = context ? context.currentTime + fadeOutMs / 1000 : 0;
    for (const gain of [ambientGainRef.current, speechGainRef.current]) {
      if (!gain || !context) continue;
      try {
        gain.gain.cancelScheduledValues(context.currentTime);
        gain.gain.setValueAtTime(gain.gain.value, context.currentTime);
        gain.gain.linearRampToValueAtTime(0, fadeEndTime);
      } catch {
        // If a browser refuses automation during teardown, the final stop still runs.
      }
    }

    const audioElement = speechAudioRef.current;
    if (audioElement) {
      const initialVolume = audioElement.volume;
      const startedAt = performance.now();
      const fadeStep = () => {
        const progress = Math.min(1, (performance.now() - startedAt) / fadeOutMs);
        audioElement.volume = Math.max(0, initialVolume * (1 - progress));
        if (progress < 1 && speechAudioRef.current === audioElement) {
          window.setTimeout(fadeStep, 80);
        }
      };
      fadeStep();
    }

    window.setTimeout(finishStop, fadeOutMs);
  }, [clearTimer, pause, stopAmbient, stopBrowserSpeech]);

  useEffect(() => {
    return () => {
      clearTimer();
      playingRef.current = false;
      stopSpeechAudio();
      stopSilence();
      stopAmbient();
      cleanupHtmlAudioElement(unlockAudioRef.current);
      unlockAudioRef.current = null;
      releaseAudioQueueItems(queueRef.current);

      const context = audioContextRef.current;
      audioContextRef.current = null;
      if (context && context.state !== "closed") {
        void context.close().catch(() => undefined);
      }
    };
  }, [cleanupHtmlAudioElement, clearTimer, stopAmbient, stopSilence, stopSpeechAudio]);

  const pruneCompleted = useCallback((requestedCount: number) => {
    const dropCount = Math.min(Math.max(0, Math.floor(requestedCount)), indexRef.current);
    if (dropCount <= 0) return 0;

    releaseAudioQueueItems(queueRef.current.slice(0, dropCount));
    indexRef.current -= dropCount;
    queueRef.current = queueRef.current.slice(dropCount);
    setSnapshot((current) => {
      const currentItem = queueRef.current[indexRef.current];
      return {
        ...current,
        currentIndex: indexRef.current,
        currentItem,
        currentPhase: currentItem?.phase ?? current.currentPhase,
      };
    });
    return dropCount;
  }, []);

  return {
    snapshot,
    play,
    pause,
    stop,
    pruneCompleted,
  };
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}
