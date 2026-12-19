"use client";

import { useCallback, useRef, useState } from "react";

export interface VoiceDiagnostic {
  engine: "elevenlabs" | "browser_tts" | "idle";
  warning: string | null;
}

export function useUltronAudio() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceDiagnostic, setVoiceDiagnostic] = useState<VoiceDiagnostic>({
    engine: "idle",
    warning: null,
  });

  const audioLevelRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speakSessionRef = useRef<number>(0);

  const stopMeterLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (watchdogRef.current !== null) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
    audioLevelRef.current = 0;
  }, []);

  const unlockAudio = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") {
          void ctx.resume();
        }
        const silent = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = silent;
        src.connect(ctx.destination);
        src.start(0);
      }
    } catch {
      // non-fatal autoplay unlock attempt
    }
    try {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.getVoices();
      }
    } catch {
      // ignore
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    speakSessionRef.current += 1;
    stopMeterLoop();

    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
      } catch {
        // already stopped
      }
      activeSourceRef.current.disconnect();
      activeSourceRef.current = null;
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    setIsSpeaking(false);
  }, [stopMeterLoop]);

  const speakWithBrowserFallback = useCallback(
    (text: string, sessionId: number, warningMessage: string | null) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setVoiceDiagnostic({
          engine: "browser_tts",
          warning: warningMessage || "Speech synthesis is unavailable in this browser.",
        });
        setIsSpeaking(false);
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => /en/i.test(v.lang) && /(male|daniel|david|alex|google uk|george)/i.test(v.name)) ||
        voices.find((v) => /en/i.test(v.lang));
      if (preferred) {
        utterance.voice = preferred;
      }
      utterance.pitch = 0.82;
      utterance.rate = 1.02;

      setVoiceDiagnostic({
        engine: "browser_tts",
        warning: warningMessage,
      });
      setIsSpeaking(true);

      let boundaryBoost = 0.72;
      const startedAt = performance.now();

      utterance.onboundary = () => {
        boundaryBoost = 0.95;
      };

      const pumpEnvelope = () => {
        if (speakSessionRef.current !== sessionId) return;
        const t = (performance.now() - startedAt) * 0.001;
        boundaryBoost = Math.max(0.28, boundaryBoost * 0.91);
        const mod =
          0.35 +
          0.28 * Math.abs(Math.sin(t * 11.4)) +
          0.16 * Math.abs(Math.cos(t * 17.8));
        audioLevelRef.current = Math.min(1, Math.max(0.18, boundaryBoost * mod + 0.14));
        rafRef.current = requestAnimationFrame(pumpEnvelope);
      };

      const finish = () => {
        if (speakSessionRef.current !== sessionId) return;
        stopMeterLoop();
        setIsSpeaking(false);
      };

      utterance.onend = finish;
      utterance.onerror = finish;

      // Safety watchdog in case a browser silently drops onend
      const maxDurationMs = Math.min(60000, Math.max(6000, text.length * 140));
      watchdogRef.current = setTimeout(finish, maxDurationMs);

      rafRef.current = requestAnimationFrame(pumpEnvelope);
      window.speechSynthesis.speak(utterance);
      try {
        window.speechSynthesis.resume();
      } catch {
        // ignore
      }
    },
    [stopMeterLoop]
  );

  const speakText = useCallback(
    async (
      text: string,
      customKeys?: { elevenLabsKey?: string; voiceId?: string }
    ) => {
      const clean = text.trim();
      if (!clean) return;

      stopSpeaking();
      const sessionId = speakSessionRef.current;

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (customKeys?.elevenLabsKey?.trim()) {
        headers["x-ultron-elevenlabs-key"] = customKeys.elevenLabsKey.trim();
      }
      if (customKeys?.voiceId?.trim()) {
        headers["x-ultron-voice-id"] = customKeys.voiceId.trim();
      }

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers,
          body: JSON.stringify({ text: clean }),
        });

        if (speakSessionRef.current !== sessionId) return;

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as {
            code?: string;
            detail?: string;
            error?: string;
          };
          const warning =
            errData.code === "missing_permissions"
              ? "ElevenLabs key lacks text_to_speech scope — active browser voice synthesis."
              : errData.code === "invalid_api_key"
                ? "ElevenLabs API key was rejected (invalid_api_key) — active browser voice synthesis."
                : errData.detail || errData.error || "Using browser voice fallback.";
          speakWithBrowserFallback(clean, sessionId, warning);
          return;
        }

        const audioBytes = await res.arrayBuffer();
        if (speakSessionRef.current !== sessionId) return;

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;

        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") {
          await ctx.resume();
        }

        const decoded = await ctx.decodeAudioData(audioBytes.slice(0));
        if (speakSessionRef.current !== sessionId) return;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;

        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        activeSourceRef.current = source;

        const freqData = new Uint8Array(analyser.frequencyBinCount);
        const timeData = new Uint8Array(analyser.fftSize);

        setVoiceDiagnostic({ engine: "elevenlabs", warning: null });
        setIsSpeaking(true);

        const tick = () => {
          if (speakSessionRef.current !== sessionId) return;
          analyser.getByteFrequencyData(freqData);
          analyser.getByteTimeDomainData(timeData);

          let sumSq = 0;
          for (let i = 0; i < timeData.length; i++) {
            const norm = (timeData[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / timeData.length);

          let vocalEnergy = 0;
          const bins = Math.min(28, freqData.length);
          for (let i = 1; i < bins; i++) {
            vocalEnergy += freqData[i] / 255;
          }
          vocalEnergy /= Math.max(1, bins - 1);

          audioLevelRef.current = Math.min(
            1,
            Math.max(0.08, rms * 2.5 + vocalEnergy * 0.65)
          );
          rafRef.current = requestAnimationFrame(tick);
        };

        source.onended = () => {
          if (speakSessionRef.current !== sessionId) return;
          activeSourceRef.current = null;
          stopMeterLoop();
          setIsSpeaking(false);
        };

        rafRef.current = requestAnimationFrame(tick);
        source.start(0);
      } catch {
        if (speakSessionRef.current !== sessionId) return;
        speakWithBrowserFallback(
          clean,
          sessionId,
          "Audio stream fallback active via browser speech synthesis."
        );
      }
    },
    [speakWithBrowserFallback, stopMeterLoop, stopSpeaking]
  );

  return {
    isSpeaking,
    audioLevelRef,
    voiceDiagnostic,
    unlockAudio,
    speakText,
    stopSpeaking,
  };
}
