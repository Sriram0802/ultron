"use client";

import React from "react";
import {
  Activity,
  Brain,
  Calendar,
  Lightbulb,
  Mail,
  MessageSquare,
  Send,
  TrendingDown,
  TrendingUp,
  Tv,
} from "lucide-react";
import type { ToolTrace } from "@/lib/tools";

function formatNumber(n: unknown): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US");
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ToolTraceCard({ trace }: { trace: ToolTrace }) {
  const data = trace.result as Record<string, unknown> | null;
  if (!data || typeof data !== "object") return null;

  if (trace.name === "get_stock_quote") {
    if (typeof data.error === "string") {
      return (
        <div className="tool-card">
          <div className="tool-card-header">
            <span className="tool-card-title">
              <Activity size={13} /> Market Telemetry — {String(data.symbol || "")}
            </span>
            <span className="tool-badge">{trace.durationMs}ms</span>
          </div>
          <p style={{ fontSize: "0.84rem", color: "var(--negative)" }}>{data.error}</p>
        </div>
      );
    }

    const dayChange = Number(data.dayChange ?? 0);
    const dayPct = Number(data.dayChangePercent ?? 0);
    const monthPct = Number(data.monthChangePercent ?? 0);
    const rangePct =
      typeof data.fiftyTwoWeekPositionPercent === "number"
        ? Math.max(0, Math.min(100, data.fiftyTwoWeekPositionPercent))
        : null;
    const isUp = dayChange >= 0;

    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            {isUp ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
            {String(data.symbol)} · {String(data.name || "")}
          </span>
          <span className="tool-badge">
            {String(data.exchange || "Market")} · {trace.durationMs}ms
          </span>
        </div>

        <div className="stock-top-row">
          <div className="stock-price">
            {String(data.currency || "USD")} {Number(data.price).toFixed(2)}
          </div>
          <div
            className={isUp ? "delta-pos" : "delta-neg"}
            style={{ fontFamily: "var(--font-mono)", fontSize: "0.85rem", fontWeight: 600 }}
          >
            {isUp ? "+" : ""}
            {dayChange.toFixed(2)} ({isUp ? "+" : ""}
            {dayPct.toFixed(2)}% 1D)
          </div>
        </div>

        <div className="stock-metrics-grid">
          <div className="metric-cell">
            <div className="metric-label">1M Return</div>
            <div className={`metric-val ${monthPct >= 0 ? "delta-pos" : "delta-neg"}`}>
              {monthPct >= 0 ? "+" : ""}
              {monthPct.toFixed(2)}%
            </div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">SMA 5 / 20</div>
            <div className="metric-val">
              {typeof data.sma5 === "number" ? data.sma5.toFixed(2) : "—"} /{" "}
              {typeof data.sma20 === "number" ? data.sma20.toFixed(2) : "—"}
            </div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">30D Volatility</div>
            <div className="metric-val">
              {typeof data.annualizedVolatilityPercent === "number"
                ? `${data.annualizedVolatilityPercent}%`
                : "—"}
            </div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">52W Range</div>
            <div className="metric-val">
              {typeof data.fiftyTwoWeekLow === "number"
                ? data.fiftyTwoWeekLow.toFixed(2)
                : "—"}
              –
              {typeof data.fiftyTwoWeekHigh === "number"
                ? data.fiftyTwoWeekHigh.toFixed(2)
                : "—"}
            </div>
          </div>
        </div>

        {rangePct !== null && (
          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "0.68rem",
                fontFamily: "var(--font-mono)",
                color: "var(--text-muted)",
                marginBottom: "4px",
              }}
            >
              <span>52W Low</span>
              <span>Position: {rangePct.toFixed(0)}%</span>
              <span>52W High</span>
            </div>
            <div className="range-bar-track">
              <div className="range-bar-fill" style={{ width: `${rangePct}%` }} />
            </div>
          </div>
        )}

        {typeof data.shortAnalysis === "string" && (
          <p style={{ fontSize: "0.82rem", color: "var(--text-secondary)", lineHeight: 1.48 }}>
            {data.shortAnalysis}
          </p>
        )}

        <div className="disclaimer-note">
          {String(
            data.disclaimer ||
              "Informational analysis only — not financial or investment advice."
          )}
        </div>
      </div>
    );
  }

  if (trace.name === "youtube_channel_stats") {
    const uploads = Array.isArray(data.recentUploads)
      ? (data.recentUploads as Array<{ videoId: string; title: string; publishedAt: string }>)
      : [];

    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            <Tv size={13} /> {String(data.title || "YouTube Channel")}
          </span>
          <span className="tool-badge">
            {data.mode === "live_api" ? "Live YouTube API" : "Sandbox Preview"}
          </span>
        </div>

        <div className="stock-metrics-grid">
          <div className="metric-cell">
            <div className="metric-label">Subscribers</div>
            <div className="metric-val">{formatNumber(data.subscribers)}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">Total Views</div>
            <div className="metric-val">{formatNumber(data.totalViews)}</div>
          </div>
          <div className="metric-cell">
            <div className="metric-label">Videos</div>
            <div className="metric-val">{formatNumber(data.videoCount)}</div>
          </div>
        </div>

        {uploads.length > 0 && (
          <div className="list-stack">
            {uploads.map((u, idx) => (
              <div key={u.videoId || idx} className="list-item-row">
                <div className="list-item-title">{u.title}</div>
                <div className="list-item-sub">{formatDate(u.publishedAt)}</div>
              </div>
            ))}
          </div>
        )}

        {typeof data.note === "string" && (
          <div className="disclaimer-note">{data.note}</div>
        )}
      </div>
    );
  }

  if (trace.name === "youtube_latest_comments") {
    const comments = Array.isArray(data.comments)
      ? (data.comments as Array<{
          commentId: string;
          author: string;
          text: string;
          likeCount: number;
          publishedAt: string;
        }>)
      : [];

    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            <MessageSquare size={13} /> Latest Channel Comments
          </span>
          <span className="tool-badge">
            {data.mode === "live_api" ? "Live YouTube API" : "Sandbox Preview"}
          </span>
        </div>
        <div className="list-stack">
          {comments.map((c) => (
            <div key={c.commentId} className="list-item-row">
              <div className="list-item-title">
                {c.author} · <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>{c.likeCount} likes</span>
              </div>
              <div style={{ marginTop: "3px", color: "var(--text-secondary)" }}>{c.text}</div>
            </div>
          ))}
        </div>
        {typeof data.note === "string" && (
          <div className="disclaimer-note">{data.note}</div>
        )}
      </div>
    );
  }

  if (trace.name === "youtube_upload_ideas") {
    const ideas = Array.isArray(data.ideas)
      ? (data.ideas as Array<{
          title: string;
          hook: string;
          format: string;
          whyItWorks: string;
        }>)
      : [];

    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            <Lightbulb size={13} /> Upload Concepts ({ideas.length})
          </span>
          <span className="tool-badge">
            Memory Context: {String(data.basedOnMemoryCount ?? 0)} facts
          </span>
        </div>
        <div className="list-stack">
          {ideas.map((idea, idx) => (
            <div key={idx} className="list-item-row">
              <div className="list-item-title">{idea.title}</div>
              <div className="list-item-sub">{idea.format}</div>
              <div style={{ marginTop: "4px", color: "var(--text-secondary)" }}>{idea.hook}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (trace.name === "calendar_list_meetings") {
    const events = Array.isArray(data.events)
      ? (data.events as Array<{
          id: string;
          summary: string;
          start: string;
          end: string;
          description?: string;
        }>)
      : [];

    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            <Calendar size={13} /> Calendar Schedule ({events.length})
          </span>
          <span className="tool-badge">
            {data.mode === "google_calendar" ? "Google Calendar" : "Local Vault"}
          </span>
        </div>
        {events.length === 0 ? (
          <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
            No upcoming meetings scheduled in this range.
          </div>
        ) : (
          <div className="list-stack">
            {events.map((ev) => (
              <div key={ev.id} className="list-item-row">
                <div className="list-item-title">{ev.summary}</div>
                <div className="list-item-sub">
                  {formatDate(ev.start)} → {formatDate(ev.end)}
                </div>
              </div>
            ))}
          </div>
        )}
        {typeof data.note === "string" && (
          <div className="disclaimer-note">{data.note}</div>
        )}
      </div>
    );
  }

  if (trace.name === "calendar_create_meeting") {
    const ev = data.event as
      | { id: string; summary: string; start: string; end: string }
      | undefined;

    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            <Calendar size={13} /> Meeting Scheduled
          </span>
          <span className="tool-badge">
            {data.mode === "google_calendar" ? "Google Calendar" : "Local Vault"}
          </span>
        </div>
        {ev ? (
          <div className="list-item-row">
            <div className="list-item-title">{ev.summary}</div>
            <div className="list-item-sub">
              {formatDate(ev.start)} → {formatDate(ev.end)}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: "0.82rem", color: "var(--negative)" }}>
            {String(data.error || "Unable to schedule event.")}
          </div>
        )}
      </div>
    );
  }

  if (trace.name === "gmail_list_messages") {
    const messages = Array.isArray(data.messages)
      ? (data.messages as Array<{
          id: string;
          from: string;
          subject: string;
          date: string;
          snippet: string;
          unread?: boolean;
          folder?: string;
        }>)
      : [];

    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            <Mail size={13} /> Mail Inbox ({messages.length})
          </span>
          <span className="tool-badge">
            {data.mode === "gmail_api" ? "Gmail API" : "Local Vault"}
          </span>
        </div>
        {messages.length === 0 ? (
          <div style={{ fontSize: "0.82rem", color: "var(--text-secondary)" }}>
            No matching messages found.
          </div>
        ) : (
          <div className="list-stack">
            {messages.map((m) => (
              <div key={m.id} className="list-item-row">
                <div className="list-item-title">
                  {m.unread ? "● " : ""}
                  {m.subject}
                </div>
                <div className="list-item-sub">
                  {m.from} · {formatDate(m.date)}
                  {m.folder && m.folder !== "inbox" ? ` · ${m.folder}` : ""}
                </div>
                {m.snippet && (
                  <div style={{ marginTop: "3px", color: "var(--text-secondary)" }}>
                    {m.snippet}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {typeof data.note === "string" && (
          <div className="disclaimer-note">{data.note}</div>
        )}
      </div>
    );
  }

  if (trace.name === "gmail_read_message") {
    const msg = data.message as
      | {
          from?: string;
          to?: string;
          subject?: string;
          date?: string;
          body?: string;
        }
      | undefined;

    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            <Mail size={13} /> Email Message
          </span>
          <span className="tool-badge">
            {data.mode === "gmail_api" ? "Gmail API" : "Local Vault"}
          </span>
        </div>
        {msg ? (
          <div className="list-item-row">
            <div className="list-item-title">{msg.subject || "(No subject)"}</div>
            <div className="list-item-sub">
              From: {msg.from || "—"} → To: {msg.to || "—"}
              {msg.date ? ` · ${formatDate(msg.date)}` : ""}
            </div>
            <div
              style={{
                marginTop: "6px",
                color: "var(--text-secondary)",
                whiteSpace: "pre-wrap",
              }}
            >
              {msg.body || ""}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: "0.82rem", color: "var(--negative)" }}>
            {String(data.error || "Message not found.")}
          </div>
        )}
        {typeof data.note === "string" && (
          <div className="disclaimer-note">{data.note}</div>
        )}
      </div>
    );
  }

  if (trace.name === "gmail_send_email") {
    const msg = data.message as
      | { to?: string; subject?: string; body?: string }
      | undefined;
    const isDraft = Boolean(data.draftOnly);

    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            <Send size={13} /> {isDraft ? "Draft Saved" : "Email Sent"}
          </span>
          <span className="tool-badge">
            {data.mode === "gmail_api" ? "Gmail API" : "Local Vault"}
          </span>
        </div>
        {msg ? (
          <div className="list-item-row">
            <div className="list-item-title">{msg.subject || "(No subject)"}</div>
            <div className="list-item-sub">To: {msg.to || "—"}</div>
            {msg.body && (
              <div
                style={{
                  marginTop: "4px",
                  color: "var(--text-secondary)",
                  whiteSpace: "pre-wrap",
                }}
              >
                {msg.body.slice(0, 220)}
                {msg.body.length > 220 ? "..." : ""}
              </div>
            )}
          </div>
        ) : (
          <div style={{ fontSize: "0.82rem", color: "var(--negative)" }}>
            {String(data.error || "Unable to send email.")}
          </div>
        )}
        {typeof data.note === "string" && (
          <div className="disclaimer-note">{data.note}</div>
        )}
      </div>
    );
  }

  if (
    trace.name === "save_memory" ||
    trace.name === "delete_memory" ||
    trace.name === "list_memories"
  ) {
    const mem = data.memory as { fact?: string; category?: string } | undefined;
    const deleted = data.deleted as { fact?: string } | null | undefined;
    return (
      <div className="tool-card">
        <div className="tool-card-header">
          <span className="tool-card-title">
            <Brain size={13} /> Memory Core · {trace.name.replace("_", " ")}
          </span>
          <span className="tool-badge">
            {typeof data.totalFacts === "number"
              ? `${data.totalFacts} facts`
              : `${trace.durationMs}ms`}
          </span>
        </div>
        {mem?.fact && (
          <div className="list-item-row">
            <span className="memory-cat">{mem.category || "general"}</span>
            <div className="list-item-title">{mem.fact}</div>
          </div>
        )}
        {deleted?.fact && (
          <div className="list-item-row">
            <div className="list-item-sub">Removed from Memory Core</div>
            <div className="list-item-title">{deleted.fact}</div>
          </div>
        )}
      </div>
    );
  }

  return null;
}
