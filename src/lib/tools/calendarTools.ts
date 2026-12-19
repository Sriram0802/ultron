import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { getEnvConfig, isPluginCliConnected } from "../env";

const execFileAsync = promisify(execFile);

export interface CalendarEventItem {
  id: string;
  summary: string;
  start: string;
  end: string;
  description?: string;
  location?: string;
  attendees?: string[];
  htmlLink?: string;
  source: "google_calendar" | "local_vault";
}

const TMP_CALENDAR_PATH = "/tmp/ultron-calendar.json";

function getPrimaryCalendarPath(): string {
  if (process.env.CALENDAR_FILE_PATH) {
    return process.env.CALENDAR_FILE_PATH;
  }
  if (process.env.VERCEL) {
    return TMP_CALENDAR_PATH;
  }
  return path.join(process.cwd(), "data", "calendar.json");
}

function buildSeedEvents(): CalendarEventItem[] {
  const now = new Date();
  const slot1Start = new Date(now.getTime() + 3 * 3600_000);
  slot1Start.setMinutes(0, 0, 0);
  const slot1End = new Date(slot1Start.getTime() + 45 * 60_000);

  const slot2Start = new Date(now.getTime() + 26 * 3600_000);
  slot2Start.setMinutes(0, 0, 0);
  const slot2End = new Date(slot2Start.getTime() + 30 * 60_000);

  return [
    {
      id: "ultron_seed_1",
      summary: "Ultron Architecture & Tool Telemetry Review",
      start: slot1Start.toISOString(),
      end: slot1End.toISOString(),
      description: "Internal system review (local vault sample event).",
      source: "local_vault",
    },
    {
      id: "ultron_seed_2",
      summary: "YouTube Script & Content Pipeline Sync",
      start: slot2Start.toISOString(),
      end: slot2End.toISOString(),
      description: "Review upcoming channel upload hooks and comment feedback.",
      source: "local_vault",
    },
  ];
}

let calendarMutex: Promise<void> = Promise.resolve();

function withCalendarLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = calendarMutex.then(fn, fn);
  calendarMutex = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function atomicWriteCalendarFile(filePath: string, payload: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 7)}.tmp`;
  await fs.writeFile(tmpPath, payload, "utf-8");
  await fs.rename(tmpPath, filePath);
}

async function readLocalEventsUnlocked(): Promise<CalendarEventItem[]> {
  const candidates = Array.from(new Set([getPrimaryCalendarPath(), TMP_CALENDAR_PATH]));
  for (const filePath of candidates) {
    try {
      const raw = await fs.readFile(filePath, "utf-8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed as CalendarEventItem[];
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") continue;
    }
  }
  const seeded = buildSeedEvents();
  await writeLocalEventsUnlocked(seeded).catch(() => {});
  return seeded;
}

async function writeLocalEventsUnlocked(events: CalendarEventItem[]): Promise<void> {
  const primary = getPrimaryCalendarPath();
  const payload = JSON.stringify(events, null, 2) + "\n";

  try {
    await atomicWriteCalendarFile(primary, payload);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (
      primary !== TMP_CALENDAR_PATH &&
      (code === "EROFS" || code === "EACCES" || code === "EPERM")
    ) {
      await atomicWriteCalendarFile(TMP_CALENDAR_PATH, payload);
    } else {
      throw err;
    }
  }
}

function readLocalEvents(): Promise<CalendarEventItem[]> {
  return withCalendarLock(() => readLocalEventsUnlocked());
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf-8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function getGoogleCalendarToken(): Promise<string | null> {
  const cfg = getEnvConfig();
  if (cfg.googleCalendarAccessToken) {
    return cfg.googleCalendarAccessToken;
  }

  // OAuth2 Refresh Token flow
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

  // Service Account JWT flow
  if (cfg.googleServiceAccountEmail && cfg.googlePrivateKey) {
    try {
      const now = Math.floor(Date.now() / 1000);
      const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
      const claim = base64UrlEncode(
        JSON.stringify({
          iss: cfg.googleServiceAccountEmail,
          scope: "https://www.googleapis.com/auth/calendar",
          aud: "https://oauth2.googleapis.com/token",
          exp: now + 3600,
          iat: now,
        })
      );
      const unsigned = `${header}.${claim}`;
      const signer = crypto.createSign("RSA-SHA256");
      signer.update(unsigned);
      const signature = base64UrlEncode(signer.sign(cfg.googlePrivateKey));
      const assertion = `${unsigned}.${signature}`;

      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion,
        }).toString(),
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

export async function toolCalendarListMeetings(args: Record<string, unknown>) {
  const cfg = getEnvConfig();
  const maxResults =
    typeof args.maxResults === "number" && Number.isFinite(args.maxResults)
      ? Math.max(1, Math.min(20, Math.round(args.maxResults)))
      : 8;
  const timeMin =
    typeof args.timeMin === "string" && args.timeMin.trim()
      ? new Date(args.timeMin).toISOString()
      : new Date().toISOString();
  const timeMax =
    typeof args.timeMax === "string" && args.timeMax.trim()
      ? new Date(args.timeMax).toISOString()
      : undefined;

  const token = await getGoogleCalendarToken();

  if (token) {
    try {
      const params = new URLSearchParams({
        singleEvents: "true",
        orderBy: "startTime",
        timeMin,
        maxResults: String(maxResults),
      });
      if (timeMax) params.set("timeMax", timeMax);

      const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        cfg.googleCalendarId
      )}/events?${params.toString()}`;

      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });

      if (res.ok) {
        const data = (await res.json()) as {
          items?: Array<{
            id: string;
            summary?: string;
            description?: string;
            location?: string;
            htmlLink?: string;
            start?: { dateTime?: string; date?: string };
            end?: { dateTime?: string; date?: string };
            attendees?: Array<{ email?: string }>;
          }>;
        };

        const events: CalendarEventItem[] = (data.items || []).map((ev) => ({
          id: ev.id,
          summary: ev.summary || "(Untitled Event)",
          start: ev.start?.dateTime || ev.start?.date || "",
          end: ev.end?.dateTime || ev.end?.date || "",
          description: ev.description,
          location: ev.location,
          htmlLink: ev.htmlLink,
          attendees: (ev.attendees || []).map((a) => a.email || "").filter(Boolean),
          source: "google_calendar",
        }));

        return {
          mode: "google_calendar" as const,
          calendarId: cfg.googleCalendarId,
          count: events.length,
          events,
        };
      }
    } catch {
      // fall through cleanly to CLI or local vault fallback
    }
  }

  if (isPluginCliConnected("gcalendar")) {
    try {
      const cliArgs = [
        "readonly",
        "events",
        "--cal",
        cfg.googleCalendarId,
        "--start",
        timeMin,
        ...(timeMax ? ["--end", timeMax] : []),
        "--max",
        String(maxResults),
        "--json",
      ];
      const { stdout } = await execFileAsync(
        "/opt/antigravity/bin/gcalendar",
        cliArgs,
        { timeout: 12000, maxBuffer: 2 * 1024 * 1024 }
      );
      const parsed = JSON.parse(stdout) as unknown;
      const items = Array.isArray(parsed)
        ? (parsed as Array<{
            id: string;
            summary?: string;
            description?: string;
            location?: string;
            htmlLink?: string;
            start?: { dateTime?: string; date?: string };
            end?: { dateTime?: string; date?: string };
            attendees?: Array<{ email?: string }>;
          }>)
        : [];

      const events: CalendarEventItem[] = items.map((ev) => ({
        id: ev.id,
        summary: ev.summary || "(Untitled Event)",
        start: ev.start?.dateTime || ev.start?.date || "",
        end: ev.end?.dateTime || ev.end?.date || "",
        description: ev.description,
        location: ev.location,
        htmlLink: ev.htmlLink,
        attendees: (ev.attendees || []).map((a) => a.email || "").filter(Boolean),
        source: "google_calendar",
      }));

      return {
        mode: "google_calendar" as const,
        calendarId: cfg.googleCalendarId,
        count: events.length,
        events,
      };
    } catch {
      // fall through cleanly to local vault fallback
    }
  }

  const allEvents = await readLocalEvents();
  const minMs = new Date(timeMin).getTime();
  const maxMs = timeMax ? new Date(timeMax).getTime() : Number.POSITIVE_INFINITY;

  const filtered = allEvents
    .filter((ev) => {
      const s = new Date(ev.start).getTime();
      return Number.isFinite(s) && s >= minMs - 3600_000 && s <= maxMs;
    })
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
    .slice(0, maxResults);

  return {
    mode: "local_vault" as const,
    calendarId: "local-vault",
    count: filtered.length,
    events: filtered,
    note: "Using local calendar vault. Configure GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN (or Service Account) in .env to sync directly with Google Calendar.",
  };
}

export async function toolCalendarCreateMeeting(args: Record<string, unknown>) {
  const cfg = getEnvConfig();
  const summary = typeof args.summary === "string" ? args.summary.trim() : "";
  const startRaw = typeof args.startIso === "string" ? args.startIso.trim() : "";
  const endRaw = typeof args.endIso === "string" ? args.endIso.trim() : "";
  const durationMinutes =
    typeof args.durationMinutes === "number" && Number.isFinite(args.durationMinutes)
      ? Math.max(5, Math.min(480, Math.round(args.durationMinutes)))
      : 30;
  const description = typeof args.description === "string" ? args.description.trim() : undefined;
  const attendees = Array.isArray(args.attendees)
    ? args.attendees.filter((a): a is string => typeof a === "string" && a.includes("@"))
    : undefined;

  if (!summary) {
    return { error: "Missing meeting 'summary' (title)." };
  }

  const startDate = startRaw ? new Date(startRaw) : new Date(Date.now() + 3600_000);
  if (Number.isNaN(startDate.getTime())) {
    return { error: `Invalid startIso date string: '${startRaw}'.` };
  }

  const endDate = endRaw
    ? new Date(endRaw)
    : new Date(startDate.getTime() + durationMinutes * 60_000);
  if (Number.isNaN(endDate.getTime())) {
    return { error: `Invalid endIso date string: '${endRaw}'.` };
  }

  const startIso = startDate.toISOString();
  const endIso = endDate.toISOString();

  const token = await getGoogleCalendarToken();
  if (token) {
    try {
      const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
        cfg.googleCalendarId
      )}/events`;
      const payload: Record<string, unknown> = {
        summary,
        description,
        start: { dateTime: startIso },
        end: { dateTime: endIso },
      };
      if (attendees && attendees.length > 0) {
        payload.attendees = attendees.map((email) => ({ email }));
      }

      const res = await fetch(url, {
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
          id: string;
          summary?: string;
          htmlLink?: string;
          start?: { dateTime?: string };
          end?: { dateTime?: string };
        };
        const event: CalendarEventItem = {
          id: created.id,
          summary: created.summary || summary,
          start: created.start?.dateTime || startIso,
          end: created.end?.dateTime || endIso,
          description,
          attendees,
          htmlLink: created.htmlLink,
          source: "google_calendar",
        };
        return {
          mode: "google_calendar" as const,
          created: true,
          event,
        };
      }
    } catch {
      // fall through cleanly to CLI or local vault
    }
  }

  if (isPluginCliConnected("gcalendar")) {
    try {
      const cliArgs = [
        "mutate",
        "create",
        "--cal",
        cfg.googleCalendarId,
        "--summary",
        summary,
        "--start",
        startIso,
        "--end",
        endIso,
        ...(description ? ["--description", description] : []),
        ...(attendees ? attendees.flatMap((a) => ["--attendee", a]) : []),
        "--json",
      ];
      const { stdout } = await execFileAsync(
        "/opt/antigravity/bin/gcalendar",
        cliArgs,
        { timeout: 12000, maxBuffer: 2 * 1024 * 1024 }
      );
      let eventId = `gcal_${crypto.randomUUID().slice(0, 8)}`;
      let htmlLink: string | undefined;
      try {
        const created = JSON.parse(stdout) as {
          id?: string;
          htmlLink?: string;
          start?: { dateTime?: string };
          end?: { dateTime?: string };
        };
        if (created.id) eventId = created.id;
        htmlLink = created.htmlLink;
      } catch {
        const linkMatch = stdout.match(/Link:\s*(https?:\/\/\S+)/i);
        if (linkMatch) htmlLink = linkMatch[1];
      }
      const event: CalendarEventItem = {
        id: eventId,
        summary,
        start: startIso,
        end: endIso,
        description,
        attendees,
        htmlLink,
        source: "google_calendar",
      };
      return {
        mode: "google_calendar" as const,
        created: true,
        event,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (/403|insufficient|scope|readonly/i.test(errMsg)) {
        return {
          mode: "google_calendar" as const,
          created: false,
          error:
            "Google Calendar is connected read-only; reconnect with write access to create meetings.",
        };
      }
      // fall through cleanly to local vault
    }
  }

  const event: CalendarEventItem = {
    id: `evt_${crypto.randomUUID().slice(0, 8)}`,
    summary,
    start: startIso,
    end: endIso,
    description,
    attendees,
    source: "local_vault",
  };
  await withCalendarLock(async () => {
    const existing = await readLocalEventsUnlocked();
    await writeLocalEventsUnlocked([event, ...existing]);
  });

  return {
    mode: "local_vault" as const,
    created: true,
    event,
    note: "Saved to local calendar vault (set Google Calendar credentials in .env to write directly to Google Calendar).",
  };
}
