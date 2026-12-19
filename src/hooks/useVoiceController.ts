"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionInstanceLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function playWakeChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = "sine";
    osc2.type = "triangle";
    osc1.frequency.setValueAtTime(420, now);
    osc1.frequency.exponentialRampToValueAtTime(760, now + 0.14);
    osc2.frequency.setValueAtTime(630, now);
    osc2.frequency.exponentialRampToValueAtTime(980, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.24);
    osc2.stop(now + 0.24);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 350);
  } catch {
    // non-critical audio cue
  }
}

const WAKE_REGEX = /\b(?:hey|ok|okay|hi|yo)?\s*ultron\b[\s,:-]*(.*)/i;

export function useVoiceController(options: {
  isSpeaking: boolean;
  isThinking: boolean;
  onTranscriptReady: (transcript: string) => void;
}) {
  const { isSpeaking, isThinking, onTranscriptReady } = options;

  const speechSupported = useSyncExternalStore(
    () => () => {},
    () => Boolean(getSpeechRecognitionCtor()),
    () => true
  );
  const [wakeArmed, setWakeArmed] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const wakeArmedRef = useRef(false);
  const isListeningRef = useRef(false);
  const isSpeakingRef = useRef(isSpeaking);
  const isThinkingRef = useRef(isThinking);
  const onTranscriptRef = useRef(onTranscriptReady);
  const startWakeListenerRef = useRef<() => void>(() => {});

  const pttRecRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const wakeRecRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const pttBufferRef = useRef<string>("");
  const wakeCaptureWindowRef = useRef<number>(0);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    isThinkingRef.current = isThinking;
  }, [isThinking]);

  useEffect(() => {
    onTranscriptRef.current = onTranscriptReady;
  }, [onTranscriptReady]);

  const stopWakeListener = useCallback(() => {
    if (wakeRecRef.current) {
      try {
        wakeRecRef.current.onend = null;
        wakeRecRef.current.abort();
      } catch {
        // ignore
      }
      wakeRecRef.current = null;
    }
  }, []);

  const startWakeListener = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || !wakeArmedRef.current || isListeningRef.current || isSpeakingRef.current) {
      return;
    }
    if (wakeRecRef.current) return;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";

    rec.onresult = (event) => {
      if (isSpeakingRef.current || isListeningRef.current) return;

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = (result[0]?.transcript || "").trim();
        if (!transcript) continue;

        const now = Date.now();
        const wakeMatch = transcript.match(WAKE_REGEX);

        if (wakeMatch) {
          const commandRemainder = (wakeMatch[1] || "").trim();
          if (result.isFinal && commandRemainder.length >= 2) {
            playWakeChime();
            setInterimTranscript("");
            wakeCaptureWindowRef.current = 0;
            onTranscriptRef.current(commandRemainder);
          } else {
            if (wakeCaptureWindowRef.current === 0) {
              playWakeChime();
            }
            wakeCaptureWindowRef.current = now + 7000;
            setInterimTranscript(
              commandRemainder
                ? `Wake detected: "${commandRemainder}"`
                : 'Wake detected — speak your command...'
            );
          }
          continue;
        }

        // Two-step wake: "Hey Ultron" followed by next phrase within 7s
        if (wakeCaptureWindowRef.current > now) {
          setInterimTranscript(transcript);
          if (result.isFinal && transcript.length >= 2) {
            wakeCaptureWindowRef.current = 0;
            setInterimTranscript("");
            onTranscriptRef.current(transcript);
          }
        }
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        setVoiceError("Microphone permission denied. Enable mic access in your browser.");
        wakeArmedRef.current = false;
        setWakeArmed(false);
        stopWakeListener();
      }
    };

    rec.onend = () => {
      wakeRecRef.current = null;
      if (wakeArmedRef.current && !isListeningRef.current && !isSpeakingRef.current) {
        setTimeout(() => {
          startWakeListenerRef.current();
        }, 300);
      }
    };

    try {
      wakeRecRef.current = rec;
      rec.start();
    } catch {
      wakeRecRef.current = null;
    }
  }, [stopWakeListener]);

  useEffect(() => {
    startWakeListenerRef.current = startWakeListener;
  }, [startWakeListener]);

  // Pause wake recognition while Ultron speaks so it never triggers on itself
  useEffect(() => {
    if (!wakeArmed) {
      stopWakeListener();
      return;
    }
    if (isSpeaking || isListening) {
      stopWakeListener();
      return;
    }
    const timer = setTimeout(() => {
      startWakeListener();
    }, 350);
    return () => clearTimeout(timer);
  }, [wakeArmed, isSpeaking, isListening, startWakeListener, stopWakeListener]);

  const toggleWakeMode = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError("Web Speech API is unavailable in this browser. Use Chrome/Edge or type below.");
      return;
    }
    setVoiceError(null);
    const next = !wakeArmedRef.current;
    wakeArmedRef.current = next;
    setWakeArmed(next);
    if (!next) {
      wakeCaptureWindowRef.current = 0;
      setInterimTranscript("");
      stopWakeListener();
    }
  }, [stopWakeListener]);

  const startPushToTalk = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError("Web Speech API is unavailable in this browser. Use Chrome/Edge or type below.");
      return;
    }
    if (isListeningRef.current || isThinkingRef.current) return;

    setVoiceError(null);
    stopWakeListener();
    pttBufferRef.current = "";
    setInterimTranscript("Listening...");
    isListeningRef.current = true;
    setIsListening(true);

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";

    let latestTranscript = "";

    rec.onresult = (event) => {
      let combined = "";
      for (let i = 0; i < event.results.length; i++) {
        combined += (event.results[i][0]?.transcript || "") + " ";
      }
      latestTranscript = combined.trim();
      pttBufferRef.current = latestTranscript;
      if (latestTranscript) {
        setInterimTranscript(latestTranscript);
      }
    };

    rec.onerror = (ev) => {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        setVoiceError("Microphone access denied. Allow mic permission in browser settings.");
      } else if (ev.error !== "aborted" && ev.error !== "no-speech") {
        setVoiceError(`Voice recognition error: ${ev.error}`);
      }
      isListeningRef.current = false;
      setIsListening(false);
    };

    rec.onend = () => {
      pttRecRef.current = null;
      isListeningRef.current = false;
      setIsListening(false);
      const finalSpeech = (pttBufferRef.current || latestTranscript).trim();
      pttBufferRef.current = "";
      setInterimTranscript("");
      if (finalSpeech) {
        onTranscriptRef.current(finalSpeech);
      }
      if (wakeArmedRef.current && !isSpeakingRef.current) {
        setTimeout(() => startWakeListener(), 350);
      }
    };

    try {
      pttRecRef.current = rec;
      rec.start();
    } catch {
      isListeningRef.current = false;
      setIsListening(false);
      setInterimTranscript("");
    }
  }, [startWakeListener, stopWakeListener]);

  const stopPushToTalk = useCallback(() => {
    if (pttRecRef.current && isListeningRef.current) {
      try {
        pttRecRef.current.stop();
      } catch {
        isListeningRef.current = false;
        setIsListening(false);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      stopWakeListener();
      if (pttRecRef.current) {
        try {
          pttRecRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, [stopWakeListener]);

  return {
    speechSupported,
    wakeArmed,
    isListening,
    interimTranscript,
    voiceError,
    clearVoiceError: () => setVoiceError(null),
    toggleWakeMode,
    startPushToTalk,
    stopPushToTalk,
  };
}
