"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Mic,
  MicOff,
  Radio,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { UltronCore, type CoreMode } from "@/components/UltronCore";
import { ToolTraceCard } from "@/components/ToolTraceCard";
import { MemoryPanel } from "@/components/MemoryPanel";
import { useUltronAudio } from "@/hooks/useUltronAudio";
import { useVoiceController } from "@/hooks/useVoiceController";
import type { PublicSystemStatus } from "@/lib/env";
import type { MemoryCategory, MemoryFact } from "@/lib/memory";
import type { ToolTrace } from "@/lib/tools";

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  spokenReply?: string;
  toolTraces?: ToolTrace[];
  modelUsed?: string;
  timestamp: string;
}

const LOCAL_MEMORY_KEY = "ultron_memories_v1";
const LOCAL_KEYS_STORAGE = "ultron_client_keys_v1";

interface ClientApiKeys {
  geminiKey: string;
  elevenLabsKey: string;
  voiceId: string;
}

const EMPTY_CLIENT_KEYS: ClientApiKeys = {
  geminiKey: "",
  elevenLabsKey: "",
  voiceId: "",
};

const QUICK_COMMANDS = [
  "Remember I'm building AI projects in TypeScript",
  "Check NVDA stock quote and short analysis",
  "Give me YouTube channel stats and 3 upload ideas",
  "Check my latest emails and upcoming meetings",
];

function readLocalKeys(): ClientApiKeys {
  if (typeof window === "undefined") return EMPTY_CLIENT_KEYS;
  try {
    const raw = window.localStorage.getItem(LOCAL_KEYS_STORAGE);
    if (!raw) return EMPTY_CLIENT_KEYS;
    const parsed = JSON.parse(raw) as Partial<ClientApiKeys>;
    return {
      geminiKey: typeof parsed.geminiKey === "string" ? parsed.geminiKey.trim() : "",
      elevenLabsKey:
        typeof parsed.elevenLabsKey === "string" ? parsed.elevenLabsKey.trim() : "",
      voiceId: typeof parsed.voiceId === "string" ? parsed.voiceId.trim() : "",
    };
  } catch {
    return EMPTY_CLIENT_KEYS;
  }
}

function writeLocalKeys(keys: ClientApiKeys) {
  if (typeof window === "undefined") return;
  try {
    if (!keys.geminiKey && !keys.elevenLabsKey && !keys.voiceId) {
      window.localStorage.removeItem(LOCAL_KEYS_STORAGE);
    } else {
      window.localStorage.setItem(LOCAL_KEYS_STORAGE, JSON.stringify(keys));
    }
  } catch {
    // ignore storage quota failures
  }
}

function readLocalMemories(): MemoryFact[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_MEMORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MemoryFact[]) : [];
  } catch {
    return [];
  }
}

function writeLocalMemories(facts: MemoryFact[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_MEMORY_KEY, JSON.stringify(facts));
  } catch {
    // ignore storage quota failures
  }
}

async function parseApiResponse<T>(res: Response): Promise<T> {
  const raw = await res.text();
  let parsed: unknown = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const errMessage =
      parsed &&
      typeof parsed === "object" &&
      typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : `HTTP ${res.status}: ${raw.slice(0, 140) || res.statusText}`;
    throw new Error(errMessage);
  }

  if (parsed === null) {
    throw new Error(`Unexpected non-JSON response (HTTP ${res.status}).`);
  }

  return parsed as T;
}

export default function UltronPage() {
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [memories, setMemories] = useState<MemoryFact[]>([]);
  const [status, setStatus] = useState<PublicSystemStatus | null>(null);
  const [inputText, setInputText] = useState("");
  const [isThinking, setIsThinking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [clientKeys, setClientKeys] = useState<ClientApiKeys>(EMPTY_CLIENT_KEYS);
  const [draftGeminiKey, setDraftGeminiKey] = useState("");
  const [draftElevenLabsKey, setDraftElevenLabsKey] = useState("");
  const [draftVoiceId, setDraftVoiceId] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const messagesRef = useRef<ChatMessageItem[]>([]);
  const memoriesRef = useRef<MemoryFact[]>([]);
  const autoSpeakRef = useRef(autoSpeak);
  const clientKeysRef = useRef<ClientApiKeys>(EMPTY_CLIENT_KEYS);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  useEffect(() => {
    autoSpeakRef.current = autoSpeak;
  }, [autoSpeak]);

  useEffect(() => {
    clientKeysRef.current = clientKeys;
  }, [clientKeys]);

  const {
    isSpeaking,
    audioLevelRef,
    voiceDiagnostic,
    unlockAudio,
    speakText,
    stopSpeaking,
  } = useUltronAudio();

  const submitCommand = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || isThinking) return;

      unlockAudio();
      setChatError(null);
      stopSpeaking();

      const userMsg: ChatMessageItem = {
        id: `u_${Date.now()}`,
        role: "user",
        content: text,
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        }),
      };

      const nextHistory = [...messagesRef.current, userMsg];
      setMessages(nextHistory);
      setInputText("");
      setIsThinking(true);

      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        const activeKeys = clientKeysRef.current;
        if (activeKeys.geminiKey) {
          headers["x-ultron-gemini-key"] = activeKeys.geminiKey;
        }

        const res = await fetch("/api/chat", {
          method: "POST",
          headers,
          body: JSON.stringify({
            messages: nextHistory.map((m) => ({
              role: m.role,
              content: m.content,
            })),
            clientMemories: memoriesRef.current,
          }),
        });

        const data = await parseApiResponse<{
          reply?: string;
          spokenReply?: string;
          toolTraces?: ToolTrace[];
          memories?: MemoryFact[];
          modelUsed?: string;
          error?: string;
        }>(res);

        if (!data.reply) {
          throw new Error(data.error || `Request failed with HTTP ${res.status}`);
        }

        if (Array.isArray(data.memories)) {
          setMemories(data.memories);
          writeLocalMemories(data.memories);
        }

        const assistantMsg: ChatMessageItem = {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: data.reply,
          spokenReply: data.spokenReply || data.reply,
          toolTraces: data.toolTraces || [],
          modelUsed: data.modelUsed,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
        };

        setMessages((prev) => [...prev, assistantMsg]);

        if (autoSpeakRef.current) {
          void speakText(assistantMsg.spokenReply || assistantMsg.content, {
            elevenLabsKey: activeKeys.elevenLabsKey,
            voiceId: activeKeys.voiceId,
          });
        }
      } catch (err) {
        setChatError(
          err instanceof Error ? err.message : "Failed to communicate with Ultron core."
        );
      } finally {
        setIsThinking(false);
      }
    },
    [isThinking, speakText, stopSpeaking, unlockAudio]
  );

  const {
    speechSupported,
    wakeArmed,
    isListening,
    interimTranscript,
    voiceError,
    clearVoiceError,
    toggleWakeMode,
    startPushToTalk,
    stopPushToTalk,
  } = useVoiceController({
    isSpeaking,
    isThinking,
    onTranscriptReady: submitCommand,
  });

  // Load initial memories, saved browser keys, and system status
  useEffect(() => {
    let active = true;
    const cached = readLocalMemories();
    const savedKeys = readLocalKeys();

    fetch("/api/memory")
      .then((r) => r.json())
      .then((d: { memories?: MemoryFact[] }) => {
        if (!active) return;
        if (Array.isArray(d.memories) && d.memories.length > 0) {
          setMemories(d.memories);
          writeLocalMemories(d.memories);
        } else if (cached.length > 0) {
          setMemories(cached);
        }
      })
      .catch(() => {
        if (active && cached.length > 0) {
          setMemories(cached);
        }
      });

    fetch("/api/status")
      .then((r) => r.json())
      .then((d: PublicSystemStatus) => {
        if (!active) return;
        setStatus(d);
        if (savedKeys.geminiKey || savedKeys.elevenLabsKey || savedKeys.voiceId) {
          setClientKeys(savedKeys);
          setDraftGeminiKey(savedKeys.geminiKey);
          setDraftElevenLabsKey(savedKeys.elevenLabsKey);
          setDraftVoiceId(savedKeys.voiceId);
        }
      })
      .catch(() => {
        if (
          active &&
          (savedKeys.geminiKey || savedKeys.elevenLabsKey || savedKeys.voiceId)
        ) {
          setClientKeys(savedKeys);
          setDraftGeminiKey(savedKeys.geminiKey);
          setDraftElevenLabsKey(savedKeys.elevenLabsKey);
          setDraftVoiceId(savedKeys.voiceId);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Scroll conversation to latest entry
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isThinking]);

  // Hold Space key for Push-to-Talk when no input element has focus
  useEffect(() => {
    let spaceHeld = false;

    const isEditableFocused = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName.toLowerCase();
      return (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        (el as HTMLElement).isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !e.repeat && !isEditableFocused()) {
        e.preventDefault();
        spaceHeld = true;
        startPushToTalk();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && spaceHeld) {
        e.preventDefault();
        spaceHeld = false;
        stopPushToTalk();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [startPushToTalk, stopPushToTalk]);

  const handleAddMemory = useCallback(
    async (fact: string, category: MemoryCategory) => {
      try {
        setChatError(null);
        const res = await fetch("/api/memory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ fact, category }),
        });
        const data = await parseApiResponse<{ memories?: MemoryFact[] }>(res);
        if (Array.isArray(data.memories)) {
          setMemories(data.memories);
          writeLocalMemories(data.memories);
        }
      } catch (err) {
        setChatError(
          err instanceof Error ? err.message : "Failed to save memory fact."
        );
      }
    },
    []
  );

  const handleDeleteMemory = useCallback(async (id: string) => {
    try {
      setChatError(null);
      const res = await fetch(`/api/memory?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await parseApiResponse<{ memories?: MemoryFact[] }>(res);
      if (Array.isArray(data.memories)) {
        setMemories(data.memories);
        writeLocalMemories(data.memories);
      }
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : "Failed to delete memory fact."
      );
    }
  }, []);

  const coreMode: CoreMode = useMemo(() => {
    if (isListening) return "listening";
    if (isThinking) return "thinking";
    if (isSpeaking) return "speaking";
    if (wakeArmed) return "wake_armed";
    return "idle";
  }, [isListening, isThinking, isSpeaking, wakeArmed]);

  const coreSubcaption = useMemo(() => {
    if (interimTranscript) return interimTranscript;
    if (isThinking) return "Evaluating Gemini neural graph & tool telemetry...";
    if (isSpeaking) {
      return voiceDiagnostic.engine === "elevenlabs"
        ? "Transmitting neural voice via ElevenLabs."
        : "Transmitting synthesized speech (browser fallback active).";
    }
    if (wakeArmed) return 'Continuous wake listener active — say "Hey Ultron" + command.';
    return "Hold Push-to-Talk (or Spacebar), arm Hey Ultron, or type below.";
  }, [interimTranscript, isThinking, isSpeaking, wakeArmed, voiceDiagnostic.engine]);

  const handleVerifyAndSaveKeys = useCallback(async () => {
    unlockAudio();
    setKeyBusy(true);
    setKeyFeedback(null);
    const nextKeys: ClientApiKeys = {
      geminiKey: draftGeminiKey.trim(),
      elevenLabsKey: draftElevenLabsKey.trim(),
      voiceId: draftVoiceId.trim(),
    };
    try {
      const res = await fetch("/api/verify-key", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          geminiKey: nextKeys.geminiKey || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        modelUsed?: string;
        source?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setKeyFeedback({
          ok: false,
          message: data.error || "Gemini rejected this API key.",
        });
        return;
      }
      setClientKeys(nextKeys);
      writeLocalKeys(nextKeys);
      setChatError(null);
      setKeyFeedback({
        ok: true,
        message: `Verified (${data.source === "custom" ? "custom browser key" : "server key"}) via ${data.modelUsed || "Gemini"}. Saved locally.`,
      });
    } catch (err) {
      setKeyFeedback({
        ok: false,
        message: err instanceof Error ? err.message : "Verification request failed.",
      });
    } finally {
      setKeyBusy(false);
    }
  }, [draftElevenLabsKey, draftGeminiKey, draftVoiceId, unlockAudio]);

  const handleClearLocalKeys = useCallback(() => {
    setClientKeys(EMPTY_CLIENT_KEYS);
    setDraftGeminiKey("");
    setDraftElevenLabsKey("");
    setDraftVoiceId("");
    writeLocalKeys(EMPTY_CLIENT_KEYS);
    setKeyFeedback({
      ok: true,
      message: "Cleared browser-saved keys. Using server environment variables.",
    });
  }, []);

  const hasCustomGemini = Boolean(clientKeys.geminiKey);
  const geminiReady = hasCustomGemini || Boolean(status?.gemini.configured);
  const showConfigureShortcut =
    Boolean(chatError) && /gemini_key|api key|401|403|not valid/i.test(chatError || "");

  return (
    <div className="ultron-shell">
      <header className="ultron-header">
        <div className="brand-group">
          <div className="brand-emblem" aria-hidden="true">
            <span className="brand-emblem-dot" />
          </div>
          <div>
            <h1 className="brand-title">ULTRON</h1>
            <div className="brand-subtitle">Personal Voice AI Command Core</div>
          </div>
        </div>

        <div className="header-actions">
          <button
            id="brain-status-chip"
            type="button"
            className="status-chip"
            onClick={() => setShowDiagnostics(true)}
            title="Click to open Systems & API Keys"
          >
            <span
              className={`status-dot ${geminiReady ? "online" : "warn"}`}
            />
            <span>
              {hasCustomGemini
                ? "Gemini · Custom Key"
                : status?.gemini.configured
                  ? `Gemini · ${status.gemini.model}`
                  : "Gemini Key Required"}
            </span>
          </button>

          <button
            id="auto-speak-toggle"
            type="button"
            className={`icon-btn ${autoSpeak ? "active" : ""}`}
            onClick={() => {
              unlockAudio();
              if (autoSpeak && isSpeaking) stopSpeaking();
              setAutoSpeak((v) => !v);
            }}
            title="Toggle automatic voice output"
          >
            {autoSpeak ? <Volume2 size={15} /> : <VolumeX size={15} />}
            <span>{autoSpeak ? "Voice On" : "Muted"}</span>
          </button>

          <button
            id="new-chat-btn"
            type="button"
            className="icon-btn"
            onClick={() => {
              stopSpeaking();
              setMessages([]);
              setChatError(null);
            }}
            title="Start a fresh conversation (Long-Term Memory remains active)"
          >
            <RotateCcw size={15} />
            <span>New Session</span>
          </button>

          <button
            id="diagnostics-btn"
            type="button"
            className="icon-btn"
            onClick={() => setShowDiagnostics(true)}
            title="View subsystem telemetry & configure API keys"
          >
            <SlidersHorizontal size={15} />
            <span>Systems</span>
          </button>
        </div>
      </header>

      {(voiceError || voiceDiagnostic.warning || chatError) && (
        <div className="voice-alert-banner" role="status">
          <span>{chatError || voiceError || voiceDiagnostic.warning}</span>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
            {showConfigureShortcut && (
              <button
                type="button"
                className="mini-action-btn"
                onClick={() => setShowDiagnostics(true)}
              >
                Configure API Key
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setChatError(null);
                clearVoiceError();
              }}
              aria-label="Dismiss notice"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      <main className="workspace-grid">
        <section className="command-stage" aria-label="Ultron Core and Dialogue">
          <div className="core-chamber">
            <UltronCore
              mode={coreMode}
              audioLevelRef={audioLevelRef}
              subcaption={coreSubcaption}
            />

            <div className="voice-controls-row">
              <button
                id="wake-toggle-btn"
                type="button"
                className={`wake-button ${wakeArmed ? "armed" : ""}`}
                onClick={() => {
                  unlockAudio();
                  toggleWakeMode();
                }}
                disabled={!speechSupported}
                title={
                  speechSupported
                    ? 'Toggle hands-free "Hey Ultron" wake detection'
                    : "Web Speech API not supported in this browser"
                }
              >
                <Radio size={15} />
                <span>
                  {!speechSupported
                    ? "Speech API Unavailable"
                    : wakeArmed
                      ? 'Wake Armed: "Hey Ultron"'
                      : 'Arm "Hey Ultron"'}
                </span>
              </button>

              <button
                id="ptt-btn"
                type="button"
                className={`ptt-button ${isListening ? "recording" : ""}`}
                disabled={!speechSupported || isThinking}
                onPointerDown={(e) => {
                  if (!speechSupported || isThinking) return;
                  e.preventDefault();
                  unlockAudio();
                  startPushToTalk();
                }}
                onPointerUp={() => stopPushToTalk()}
                onPointerCancel={() => stopPushToTalk()}
                onClick={() => {
                  // Supports click-toggle accessibility on keyboard/assistive devices
                  if (!speechSupported || isThinking) return;
                  if (isListening) stopPushToTalk();
                }}
                title="Hold to speak (or hold Spacebar)"
              >
                {isListening ? <MicOff size={16} /> : <Mic size={16} />}
                <span>{isListening ? "Release to Send" : "Hold Push-to-Talk"}</span>
              </button>

              {isSpeaking && (
                <button
                  id="stop-speaking-btn"
                  type="button"
                  className="stop-speak-btn"
                  onClick={stopSpeaking}
                >
                  <Square size={13} fill="currentColor" />
                  <span>Silence Core</span>
                </button>
              )}
            </div>
          </div>

          <div className="dialogue-panel">
            <div className="dialogue-scroll" ref={scrollRef} id="dialogue-stream">
              {messages.length === 0 ? (
                <div className="empty-briefing">
                  <h2>Command Core Ready</h2>
                  <p>
                    Speak &ldquo;Hey Ultron&rdquo;, hold Push-to-Talk (or Spacebar), or
                    dispatch a directive below. Facts saved to your Memory Core carry
                    across every session.
                  </p>
                  <div className="quick-prompts">
                    {QUICK_COMMANDS.map((cmd, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className="quick-chip"
                        disabled={isThinking}
                        onClick={() => submitCommand(cmd)}
                      >
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div key={msg.id} className={`msg-row ${msg.role}`}>
                    <div className="msg-meta">
                      <span>{msg.role === "user" ? "OPERATOR" : "ULTRON"}</span>
                      <span>·</span>
                      <span>{msg.timestamp}</span>
                      {msg.modelUsed && (
                        <>
                          <span>·</span>
                          <span>{msg.modelUsed}</span>
                        </>
                      )}
                    </div>

                    {msg.toolTraces && msg.toolTraces.length > 0 && (
                      <div className="tool-trace-stack">
                        {msg.toolTraces.map((t, idx) => (
                          <ToolTraceCard key={`${msg.id}_t_${idx}`} trace={t} />
                        ))}
                      </div>
                    )}

                    <div className="msg-bubble">{msg.content}</div>

                    {msg.role === "assistant" && (
                      <div className="msg-actions">
                        <button
                          type="button"
                          className="mini-action-btn"
                          onClick={() => {
                            unlockAudio();
                            void speakText(msg.spokenReply || msg.content, {
                              elevenLabsKey: clientKeys.elevenLabsKey,
                              voiceId: clientKeys.voiceId,
                            });
                          }}
                        >
                          <Volume2 size={12} />
                          <span>Replay Voice</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}

              {isThinking && (
                <div className="msg-row assistant">
                  <div className="msg-meta">
                    <Activity size={12} />
                    <span>ULTRON · PROCESSING</span>
                  </div>
                  <div className="msg-bubble" style={{ color: "var(--text-secondary)" }}>
                    Analyzing directive and executing tool calls...
                  </div>
                </div>
              )}
            </div>

            <form
              id="command-form"
              className="composer-form"
              onSubmit={(e) => {
                e.preventDefault();
                submitCommand(inputText);
              }}
            >
              <input
                id="command-input"
                type="text"
                className="composer-input"
                placeholder='Ask Ultron anything (e.g., "Check AAPL stock" or "Schedule design sync tomorrow at 2pm")...'
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                disabled={isThinking}
              />
              <button
                id="send-btn"
                type="submit"
                className="send-btn"
                disabled={isThinking || !inputText.trim()}
              >
                <Send size={15} />
                <span>Transmit</span>
              </button>
            </form>
          </div>
        </section>

        <MemoryPanel
          memories={memories}
          onAddMemory={handleAddMemory}
          onDeleteMemory={handleDeleteMemory}
        />
      </main>

      {showDiagnostics && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Ultron Subsystem Diagnostics"
          onClick={() => setShowDiagnostics(false)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="rail-header">
              <h2 className="modal-title">Systems &amp; API Keys</h2>
              <button
                id="close-diagnostics-btn"
                type="button"
                className="icon-btn"
                onClick={() => setShowDiagnostics(false)}
              >
                <X size={15} />
              </button>
            </div>

            <div className="key-config-box">
              <div className="key-config-title">API Keys (Browser Override)</div>
              <p className="key-config-hint">
                If Vercel hasn&apos;t redeployed with your Environment Variables yet — or a
                key is rejected — paste a valid Gemini key from Google AI Studio below to
                test and activate Ultron instantly in this browser.
              </p>
              <input
                id="custom-gemini-key-input"
                type="password"
                autoComplete="off"
                className="memory-input"
                placeholder="Gemini API Key (AIza...)"
                value={draftGeminiKey}
                onChange={(e) => setDraftGeminiKey(e.target.value)}
              />
              <div className="memory-add-row">
                <input
                  id="custom-elevenlabs-key-input"
                  type="password"
                  autoComplete="off"
                  className="memory-input"
                  placeholder="Optional ElevenLabs API Key"
                  value={draftElevenLabsKey}
                  onChange={(e) => setDraftElevenLabsKey(e.target.value)}
                />
                <input
                  id="custom-voice-id-input"
                  type="text"
                  autoComplete="off"
                  className="memory-input"
                  placeholder="Optional Voice ID"
                  value={draftVoiceId}
                  onChange={(e) => setDraftVoiceId(e.target.value)}
                  style={{ maxWidth: "170px" }}
                />
              </div>
              <div className="key-config-actions">
                <button
                  id="test-save-keys-btn"
                  type="button"
                  className="icon-btn active"
                  disabled={keyBusy}
                  onClick={() => void handleVerifyAndSaveKeys()}
                >
                  <span>{keyBusy ? "Testing..." : "Test & Save Keys"}</span>
                </button>
                <button
                  id="test-voice-btn"
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    unlockAudio();
                    void speakText("Ultron voice systems online.", {
                      elevenLabsKey: draftElevenLabsKey.trim() || clientKeys.elevenLabsKey,
                      voiceId: draftVoiceId.trim() || clientKeys.voiceId,
                    });
                  }}
                >
                  <Volume2 size={14} />
                  <span>Test Voice</span>
                </button>
                {(clientKeys.geminiKey ||
                  clientKeys.elevenLabsKey ||
                  clientKeys.voiceId) && (
                  <button
                    id="clear-keys-btn"
                    type="button"
                    className="icon-btn"
                    onClick={handleClearLocalKeys}
                  >
                    Clear Local Keys
                  </button>
                )}
              </div>
              {keyFeedback && (
                <div
                  id="key-feedback-msg"
                  className={`key-status-msg ${keyFeedback.ok ? "ok" : "err"}`}
                >
                  {keyFeedback.message}
                </div>
              )}
            </div>

            <div className="diag-row">
              <span>Gemini Brain</span>
              <span className="diag-detail">
                {hasCustomGemini
                  ? "Ready (Custom browser key)"
                  : status?.gemini.configured
                    ? `Ready (${status.gemini.model})`
                    : "Missing GEMINI_KEY"}
              </span>
            </div>
            <div className="diag-row">
              <span>ElevenLabs TTS</span>
              <span className="diag-detail">
                {clientKeys.elevenLabsKey
                  ? "Custom browser key active"
                  : status?.elevenLabs.configured
                    ? `Configured (${status.elevenLabs.model})`
                    : "Unconfigured (Browser fallback active)"}
              </span>
            </div>
            <div className="diag-row">
              <span>YouTube Data API</span>
              <span className="diag-detail">
                {status?.youtube.mode === "live_api"
                  ? "Live YouTube v3 Connected"
                  : "Sandbox Preview Mode"}
              </span>
            </div>
            <div className="diag-row">
              <span>Google Calendar</span>
              <span className="diag-detail">
                {status?.calendar.mode === "google_calendar"
                  ? "Live Google Calendar v3"
                  : "Local Calendar Vault"}
              </span>
            </div>
            <div className="diag-row">
              <span>Gmail / Mail</span>
              <span className="diag-detail">
                {status?.mail.mode === "gmail_api"
                  ? "Live Gmail API v1"
                  : "Local Mail Vault"}
              </span>
            </div>
            <div className="diag-row">
              <span>Long-Term Memory</span>
              <span className="diag-detail">
                {status?.memory.backend || "local_json"} ({memories.length} facts)
              </span>
            </div>
            <div className="diag-row">
              <span>Market Quotes</span>
              <span className="diag-detail">Live Yahoo Finance v8 (Info Only)</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
