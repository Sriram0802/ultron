"use client";

import React, { useState } from "react";
import { Brain, Plus, Trash2 } from "lucide-react";
import type { MemoryCategory, MemoryFact } from "@/lib/memory";

interface MemoryPanelProps {
  memories: MemoryFact[];
  onAddMemory: (fact: string, category: MemoryCategory) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

const CATEGORIES: MemoryCategory[] = [
  "identity",
  "work",
  "preference",
  "goal",
  "youtube",
  "schedule",
  "general",
];

export function MemoryPanel({
  memories,
  onAddMemory,
  onDeleteMemory,
}: MemoryPanelProps) {
  const [factInput, setFactInput] = useState("");
  const [category, setCategory] = useState<MemoryCategory>("identity");
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = factInput.trim();
    if (!clean || busy) return;
    setBusy(true);
    try {
      await onAddMemory(clean, category);
      setFactInput("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="memory-rail" aria-label="Long-Term Memory Core">
      <div className="rail-header">
        <div className="rail-title">
          <Brain size={16} color="hsl(358, 92%, 65%)" />
          <span>Memory Core</span>
        </div>
        <span className="rail-count" id="memory-count-badge">
          {memories.length} {memories.length === 1 ? "fact" : "facts"}
        </span>
      </div>

      <p className="rail-desc">
        Persistent facts injected into Ultron&apos;s system context in every chat.
        Tell Ultron anything about you or store items directly here.
      </p>

      <form className="memory-add-form" onSubmit={handleSubmit}>
        <input
          id="add-memory-input"
          type="text"
          className="memory-input"
          placeholder="Add a personal fact (e.g., My name is Alex)..."
          value={factInput}
          onChange={(e) => setFactInput(e.target.value)}
        />
        <div className="memory-add-row">
          <select
            id="add-memory-category"
            className="memory-select"
            value={category}
            onChange={(e) => setCategory(e.target.value as MemoryCategory)}
            aria-label="Memory category"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button
            id="add-memory-btn"
            type="submit"
            className="icon-btn active"
            disabled={busy || !factInput.trim()}
            style={{ flex: 1, justifyContent: "center" }}
          >
            <Plus size={14} />
            <span>Store Fact</span>
          </button>
        </div>
      </form>

      <div className="memory-list" id="memory-list">
        {memories.length === 0 ? (
          <div
            style={{
              padding: "20px 12px",
              textAlign: "center",
              fontSize: "0.8rem",
              color: "var(--text-muted)",
              border: "1px dashed var(--border-subtle)",
              borderRadius: "var(--radius-sm)",
            }}
          >
            No facts stored yet. Try saying: &ldquo;Remember I build TypeScript AI apps&rdquo;.
          </div>
        ) : (
          memories.map((m) => (
            <div key={m.id} className="memory-item">
              <div>
                <span className="memory-cat">{m.category}</span>
                <div className="memory-fact-text">{m.fact}</div>
              </div>
              <button
                type="button"
                className="memory-del-btn"
                onClick={() => onDeleteMemory(m.id)}
                title="Delete memory"
                aria-label={`Delete fact: ${m.fact}`}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
