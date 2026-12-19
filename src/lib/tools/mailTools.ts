import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getEnvConfig, isPluginCliConnected } from "../env";

const execFileAsync = promisify(execFile);

export interface MailMessageSummary {
  id: string;
  threadId?: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
  unread: boolean;
  folder: "inbox" | "sent" | "drafts";
  source: "gmail_api" | "local_vault";
}

export interface MailMessageDetail extends MailMessageSummary {
  body: string;
}

const TMP_MAIL_PATH = "/tmp/ultron-mail.json";

function getPrimaryMailPath(): string {
  if (process.env.MAIL_FILE_PATH) {
    return process.env.MAIL_FILE_PATH;
  }
  if (process.env.VERCEL) {
    return TMP_MAIL_PATH;
  }
  return path.join(process.cwd(), "data", "mail.json");
}

function buildSeedMessages(): MailMessageDetail[] {
  const now = Date.now();
  return [
    {
      id: "mail_seed_1",
      threadId: "thread_seed_1",
      from: "partnerships@aistudiolab.example",
      to: "operator@ultron.local",
      subject: "YouTube Sponsorship & Creator Demo Collaboration",
      date: new Date(now - 2 * 3600_000).toISOString(),
      snippet:
        "We loved your recent voice-agent build and would love to sponsor your next tutorial...",
      body: "Hi there,\n\nWe loved your recent voice-agent build and would love to sponsor your next YouTube tutorial featuring real-time tool calling. Let us know your availability next week for a 20-minute scoping call.\n\nBest,\nAI Studio Lab Partnerships",
      unread: true,
      folder: "inbox",
      source: "local_vault",
    },
    {
      id: "mail_seed_2",
      threadId: "thread_seed_2",
      from: "deployments@vercel.example",
      to: "operator@ultron.local",
      subject: "Production Readiness Checklist — Ultron Command Core",
      date: new Date(now - 18 * 3600_000).toISOString(),
      snippet:
        "Reminder to verify GEMINI_KEY, ELEVENLABS_KEY, and optional OAuth tokens before promoting...",
      body: "Hello Operator,\n\nYour deployment preview is queued. Before promoting to production, confirm that GEMINI_KEY, ELEVENLABS_KEY (with text_to_speech permission), VOICE_ID, YOUTUBE_API_KEY, and Google OAuth credentials are configured in project environment variables.\n\n— Automated Release Telemetry",
      unread: false,
      folder: "inbox",
      source: "local_vault",
    },
  ];
}

let mailMutex: Promise<void> = Promise.resolve();

function withMailLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = mailMutex.then(fn, fn);
  mailMutex = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function atomicWriteMailFile(filePath: string, payload: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 7)}.tmp`;
  await fs.writeFile(tmpPath, payload, "utf-8");
  await fs.rename(tmpPath, filePath);
}

async function readLocalMailUnlocked(): Promise<MailMessageDetail[]> {
  const candidates = Array.from(new Set([getPrimaryMailPath(), TMP_MAIL_PATH]));
  for (const filePath of candidates) {
    try {
      const raw = await fs.readFile(filePath, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as MailMessageDetail[];
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") continue;
    }
  }
  const seeded = buildSeedMessages();
  await writeLocalMailUnlocked(seeded).catch(() => {});
  return seeded;
}

async function writeLocalMailUnlocked(messages: MailMessageDetail[]): Promise<void> {
  const primary = getPrimaryMailPath();
  const payload = JSON.stringify(messages, null, 2) + "\n";

  try {
    await atomicWriteMailFile(primary, payload);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (
      primary !== TMP_MAIL_PATH &&
      (code === "EROFS" || code === "EACCES" || code === "EPERM")
    ) {
      await atomicWriteMailFile(TMP_MAIL_PATH, payload);
    } else {
      throw err;
    }
  }
}

function readLocalMail(): Promise<MailMessageDetail[]> {
  return withMailLock(() => readLocalMailUnlocked());
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf-8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlDecode(input: string): string {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4;
  const padded = pad ? normalized + "=".repeat(4 - pad) : normalized;
  return Buffer.from(padded, "base64").toString("utf-8");
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface GmailHeader {
  name?: string;
  value?: string;
}

interface GmailPayloadPart {
  mimeType?: string;
  headers?: GmailHeader[];
  body?: { data?: string };
  parts?: GmailPayloadPart[];
}

function getHeader(headers: GmailHeader[] | undefined, target: string): string {
  const lower = target.toLowerCase();
  const hit = (headers || []).find((h) => (h.name || "").toLowerCase() === lower);
  return hit?.value || "";
}

function extractBodyText(payload?: GmailPayloadPart): string {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return base64UrlDecode(payload.body.data).trim();
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      if (part.mimeType === "text/plain" && part.body?.data) {
        return base64UrlDecode(part.body.data).trim();
      }
    }
    for (const part of payload.parts) {
      const nested = extractBodyText(part);
      if (nested) return nested;
    }
  }
  if (payload.body?.data) {
    const decoded = base64UrlDecode(payload.body.data);
    return payload.mimeType === "text/html" ? stripHtmlTags(decoded) : decoded.trim();
  }
  return "";
}

async function getGmailAccessToken(): Promise<string | null> {
  const cfg = getEnvConfig();
  if (cfg.googleGmailAccessToken) {
    return cfg.googleGmailAccessToken;
  }

  if (cfg.googleClientId && cfg.googleClientSecret && cfg.googleRefreshToken) {
    try {
      const body = new URLSearchParams({
        client_id: cfg.googleClientId,
        client_secret: cfg.googleClientSecret,
        refresh_token: cfg.googleRefreshToken,
        grant_type: "refresh_token",
      });
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = (await res.json()) as { access_token?: string };
        if (data.access_token) return data.access_token;
      }
    } catch {
      return null;
    }
  }

  return null;
}

function toSummary(msg: MailMessageDetail): MailMessageSummary {
  return {
    id: msg.id,
    threadId: msg.threadId,
    from: msg.from,
    to: msg.to,
    subject: msg.subject,
    date: msg.date,
    snippet: msg.snippet,
    unread: msg.unread,
    folder: msg.folder,
    source: msg.source,
  };
}

export async function toolGmailListMessages(args: Record<string, unknown>) {
  const query = typeof args.query === "string" ? args.query.trim() : "";
  const maxResults =
    typeof args.maxResults === "number" && Number.isFinite(args.maxResults)
      ? Math.max(1, Math.min(15, Math.round(args.maxResults)))
      : 6;

  const token = await getGmailAccessToken();
  if (token) {
    try {
      const params = new URLSearchParams({ maxResults: String(maxResults) });
      if (query) params.set("q", query);

      const listRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
          cache: "no-store",
        }
      );

      if (listRes.ok) {
        const listData = (await listRes.json()) as {
          messages?: Array<{ id: string; threadId?: string }>;
        };
        const ids = listData.messages || [];

        const fetched = await Promise.all(
          ids.slice(0, maxResults).map(async (item) => {
            const detailParams = new URLSearchParams({ format: "metadata" });
            for (const h of ["From", "To", "Subject", "Date"]) {
              detailParams.append("metadataHeaders", h);
            }
            const mRes = await fetch(
              `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
                item.id
              )}?${detailParams.toString()}`,
              {
                headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
                signal: AbortSignal.timeout(8000),
                cache: "no-store",
              }
            );
            if (!mRes.ok) return null;
            const mData = (await mRes.json()) as {
              id: string;
              threadId?: string;
              snippet?: string;
              labelIds?: string[];
              payload?: { headers?: GmailHeader[] };
            };
            const labels = mData.labelIds || [];
            const folder: MailMessageSummary["folder"] = labels.includes("DRAFT")
              ? "drafts"
              : labels.includes("SENT")
                ? "sent"
                : "inbox";
            const summary: MailMessageSummary = {
              id: mData.id,
              threadId: mData.threadId || item.threadId,
              from: getHeader(mData.payload?.headers, "From") || "Unknown sender",
              to: getHeader(mData.payload?.headers, "To") || "me",
              subject: getHeader(mData.payload?.headers, "Subject") || "(No subject)",
              date: getHeader(mData.payload?.headers, "Date") || new Date().toISOString(),
              snippet: mData.snippet || "",
              unread: labels.includes("UNREAD"),
              folder,
              source: "gmail_api",
            };
            return summary;
          })
        );

        const messages = fetched.filter((m): m is MailMessageSummary => Boolean(m));
        return {
          mode: "gmail_api" as const,
          count: messages.length,
          query,
          messages,
        };
      }
    } catch {
      // fall through cleanly to CLI or local vault
    }
  }

  if (isPluginCliConnected("gmail")) {
    try {
      const searchArgs = [
        "readonly",
        "search",
        query || "in:inbox",
        "--max",
        String(maxResults),
        "--json",
      ];
      const { stdout: searchOut } = await execFileAsync(
        "/opt/antigravity/bin/gmail",
        searchArgs,
        { timeout: 12000, maxBuffer: 2 * 1024 * 1024 }
      );
      const parsedIds = JSON.parse(searchOut) as unknown;
      const ids = Array.isArray(parsedIds)
        ? (parsedIds as Array<{ id: string; threadId?: string }>)
        : [];

      const fetched = await Promise.all(
        ids.slice(0, maxResults).map(async (item) => {
          try {
            const { stdout: msgOut } = await execFileAsync(
              "/opt/antigravity/bin/gmail",
              ["readonly", "get", item.id, "--json"],
              { timeout: 12000, maxBuffer: 4 * 1024 * 1024 }
            );
            const mData = JSON.parse(msgOut) as {
              id: string;
              threadId?: string;
              snippet?: string;
              labelIds?: string[];
              payload?: { headers?: GmailHeader[] };
            };
            const labels = mData.labelIds || [];
            const folder: MailMessageSummary["folder"] = labels.includes("DRAFT")
              ? "drafts"
              : labels.includes("SENT")
                ? "sent"
                : "inbox";
            const summary: MailMessageSummary = {
              id: mData.id,
              threadId: mData.threadId || item.threadId,
              from: getHeader(mData.payload?.headers, "From") || "Unknown sender",
              to: getHeader(mData.payload?.headers, "To") || "me",
              subject: getHeader(mData.payload?.headers, "Subject") || "(No subject)",
              date: getHeader(mData.payload?.headers, "Date") || new Date().toISOString(),
              snippet: mData.snippet || "",
              unread: labels.includes("UNREAD"),
              folder,
              source: "gmail_api",
            };
            return summary;
          } catch {
            return null;
          }
        })
      );

      const messages = fetched.filter((m): m is MailMessageSummary => Boolean(m));
      return {
        mode: "gmail_api" as const,
        count: messages.length,
        query,
        messages,
      };
    } catch {
      // fall through cleanly to local vault
    }
  }

  const all = await readLocalMail();
  const tokens = query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const filtered = all
    .filter((msg) => {
      if (tokens.length === 0) return true;
      return tokens.every((tok) => {
        if (tok === "is:unread") return msg.unread;
        if (tok === "in:sent") return msg.folder === "sent";
        if (tok === "in:drafts" || tok === "is:draft") return msg.folder === "drafts";
        if (tok === "in:inbox") return msg.folder === "inbox";
        const haystack = `${msg.from} ${msg.to} ${msg.subject} ${msg.snippet} ${msg.body}`.toLowerCase();
        return haystack.includes(tok);
      });
    })
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, maxResults)
    .map(toSummary);

  return {
    mode: "local_vault" as const,
    count: filtered.length,
    query,
    messages: filtered,
    note: "Using local mail vault. Configure GOOGLE_GMAIL_ACCESS_TOKEN or GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN (with Gmail scopes) in .env to sync directly with Gmail.",
  };
}

export async function toolGmailReadMessage(args: Record<string, unknown>) {
  const messageId = typeof args.messageId === "string" ? args.messageId.trim() : "";
  if (!messageId) {
    return { error: "Missing required 'messageId' parameter." };
  }

  const token = await getGmailAccessToken();
  if (token) {
    try {
      const res = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
          messageId
        )}?format=full`,
        {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
          cache: "no-store",
        }
      );

      if (res.ok) {
        const data = (await res.json()) as {
          id: string;
          threadId?: string;
          snippet?: string;
          labelIds?: string[];
          payload?: GmailPayloadPart;
        };
        const labels = data.labelIds || [];
        const folder: MailMessageSummary["folder"] = labels.includes("DRAFT")
          ? "drafts"
          : labels.includes("SENT")
            ? "sent"
            : "inbox";
        const bodyText = extractBodyText(data.payload) || data.snippet || "";

        const message: MailMessageDetail = {
          id: data.id,
          threadId: data.threadId,
          from: getHeader(data.payload?.headers, "From") || "Unknown sender",
          to: getHeader(data.payload?.headers, "To") || "me",
          subject: getHeader(data.payload?.headers, "Subject") || "(No subject)",
          date: getHeader(data.payload?.headers, "Date") || new Date().toISOString(),
          snippet: data.snippet || bodyText.slice(0, 120),
          body: bodyText.slice(0, 4000),
          unread: labels.includes("UNREAD"),
          folder,
          source: "gmail_api",
        };
        return {
          mode: "gmail_api" as const,
          message,
        };
      }
    } catch {
      // fall through cleanly to CLI or local vault
    }
  }

  if (isPluginCliConnected("gmail")) {
    try {
      const { stdout } = await execFileAsync(
        "/opt/antigravity/bin/gmail",
        ["readonly", "get", messageId, "--json"],
        { timeout: 12000, maxBuffer: 4 * 1024 * 1024 }
      );
      const data = JSON.parse(stdout) as {
        id: string;
        threadId?: string;
        snippet?: string;
        labelIds?: string[];
        payload?: GmailPayloadPart;
      };
      const labels = data.labelIds || [];
      const folder: MailMessageSummary["folder"] = labels.includes("DRAFT")
        ? "drafts"
        : labels.includes("SENT")
          ? "sent"
          : "inbox";
      const bodyText = extractBodyText(data.payload) || data.snippet || "";

      const message: MailMessageDetail = {
        id: data.id,
        threadId: data.threadId,
        from: getHeader(data.payload?.headers, "From") || "Unknown sender",
        to: getHeader(data.payload?.headers, "To") || "me",
        subject: getHeader(data.payload?.headers, "Subject") || "(No subject)",
        date: getHeader(data.payload?.headers, "Date") || new Date().toISOString(),
        snippet: data.snippet || bodyText.slice(0, 120),
        body: bodyText.slice(0, 4000),
        unread: labels.includes("UNREAD"),
        folder,
        source: "gmail_api",
      };
      return {
        mode: "gmail_api" as const,
        message,
      };
    } catch {
      // fall through cleanly to local vault
    }
  }

  const all = await readLocalMail();
  const lower = messageId.toLowerCase();
  const found =
    all.find((m) => m.id === messageId) ||
    all.find((m) => m.subject.toLowerCase().includes(lower));

  if (!found) {
    return {
      mode: "local_vault" as const,
      error: `Message '${messageId}' not found in local mail vault.`,
    };
  }

  return {
    mode: "local_vault" as const,
    message: found,
    note: "Loaded from local mail vault. Configure Gmail OAuth credentials in .env for live Gmail messages.",
  };
}

export async function toolGmailSendEmail(args: Record<string, unknown>) {
  const to = typeof args.to === "string" ? args.to.trim() : "";
  const subject = typeof args.subject === "string" ? args.subject.trim() : "";
  const body = typeof args.body === "string" ? args.body.trim() : "";
  const draftOnly = Boolean(args.draftOnly);

  if (!to || !to.includes("@")) {
    return { error: "Please provide a valid recipient email address in 'to'." };
  }
  if (!subject) {
    return { error: "Missing required email 'subject'." };
  }
  if (!body) {
    return { error: "Missing required email 'body'." };
  }

  const sanitizedTo = to.replace(/[\r\n]/g, "");
  const sanitizedSubject = subject.replace(/[\r\n]/g, " ");
  const token = await getGmailAccessToken();

  if (token) {
    try {
      const rfc2822 = [
        `To: ${sanitizedTo}`,
        `Subject: ${sanitizedSubject}`,
        'Content-Type: text/plain; charset="UTF-8"',
        "",
        body,
      ].join("\r\n");
      const raw = base64UrlEncode(rfc2822);

      const endpoint = draftOnly
        ? "https://gmail.googleapis.com/gmail/v1/users/me/drafts"
        : "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
      const payload = draftOnly ? { message: { raw } } : { raw };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });

      if (res.ok) {
        const created = (await res.json()) as {
          id?: string;
          threadId?: string;
          message?: { id?: string; threadId?: string };
        };
        const msgId = created.id || created.message?.id || `gm_${Date.now()}`;
        const threadId = created.threadId || created.message?.threadId;
        const message: MailMessageDetail = {
          id: msgId,
          threadId,
          from: "me",
          to: sanitizedTo,
          subject: sanitizedSubject,
          date: new Date().toISOString(),
          snippet: body.slice(0, 120),
          body,
          unread: false,
          folder: draftOnly ? "drafts" : "sent",
          source: "gmail_api",
        };
        return {
          mode: "gmail_api" as const,
          sent: !draftOnly,
          draftOnly,
          message,
        };
      }
    } catch {
      // fall through cleanly to CLI or local vault
    }
  }

  if (isPluginCliConnected("gmail")) {
    try {
      const cliArgs = [
        "mutate",
        draftOnly ? "create-draft" : "send",
        "--to",
        sanitizedTo,
        "--subject",
        sanitizedSubject,
        "--body",
        body,
        "--json",
      ];
      const { stdout } = await execFileAsync(
        "/opt/antigravity/bin/gmail",
        cliArgs,
        { timeout: 12000, maxBuffer: 2 * 1024 * 1024 }
      );
      let msgId = `gm_${Date.now()}`;
      let threadId: string | undefined;
      try {
        const created = JSON.parse(stdout) as {
          id?: string;
          threadId?: string;
          message?: { id?: string; threadId?: string };
        };
        msgId = created.id || created.message?.id || msgId;
        threadId = created.threadId || created.message?.threadId;
      } catch {
        // plain-text confirmation fallback
      }
      const message: MailMessageDetail = {
        id: msgId,
        threadId,
        from: "me",
        to: sanitizedTo,
        subject: sanitizedSubject,
        date: new Date().toISOString(),
        snippet: body.slice(0, 120),
        body,
        unread: false,
        folder: draftOnly ? "drafts" : "sent",
        source: "gmail_api",
      };
      return {
        mode: "gmail_api" as const,
        sent: !draftOnly,
        draftOnly,
        message,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (/403|insufficient|scope|readonly/i.test(errMsg)) {
        return {
          mode: "gmail_api" as const,
          sent: false,
          draftOnly,
          error:
            "Gmail is connected read-only; reconnect Gmail with full access to send or draft messages.",
        };
      }
      // fall through cleanly to local vault
    }
  }

  const message: MailMessageDetail = {
    id: `mail_${crypto.randomUUID().slice(0, 8)}`,
    threadId: `thread_${crypto.randomUUID().slice(0, 8)}`,
    from: "operator@ultron.local",
    to: sanitizedTo,
    subject: sanitizedSubject,
    date: new Date().toISOString(),
    snippet: body.slice(0, 120),
    body,
    unread: false,
    folder: draftOnly ? "drafts" : "sent",
    source: "local_vault",
  };

  await withMailLock(async () => {
    const existing = await readLocalMailUnlocked();
    await writeLocalMailUnlocked([message, ...existing]);
  });

  return {
    mode: "local_vault" as const,
    sent: !draftOnly,
    draftOnly,
    message,
    note: draftOnly
      ? "Draft saved in local mail vault (configure Gmail OAuth in .env to save directly to Gmail)."
      : "Recorded in local mail vault sent folder (configure Gmail OAuth in .env to send via Gmail).",
  };
}
