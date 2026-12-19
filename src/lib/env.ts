import fs from "node:fs";

export interface EnvConfig {
  geminiKey: string;
  geminiKeys: string[];
  geminiModel: string;
  elevenLabsKey: string;
  voiceId: string;
  elevenLabsModel: string;
  youtubeApiKey: string;
  youtubeChannelId: string;
  youtubeAccessToken: string;
  googleCalendarAccessToken: string;
  googleGmailAccessToken: string;
  googleClientId: string;
  googleClientSecret: string;
  googleRefreshToken: string;
  googleServiceAccountEmail: string;
  googlePrivateKey: string;
  googleCalendarId: string;
  kvRestApiUrl: string;
  kvRestApiToken: string;
}

export interface PublicSystemStatus {
  gemini: {
    configured: boolean;
    model: string;
  };
  elevenLabs: {
    configured: boolean;
    voiceConfigured: boolean;
    model: string;
  };
  youtube: {
    configured: boolean;
    mode: "live_api" | "sandbox_preview";
  };
  calendar: {
    configured: boolean;
    mode: "google_calendar" | "local_vault";
  };
  mail: {
    configured: boolean;
    mode: "gmail_api" | "local_vault";
  };
  memory: {
    backend: "vercel_kv" | "tmp_json" | "local_json";
  };
  stocks: {
    provider: "yahoo_finance";
    mode: "live";
  };
}

export function isPluginCliConnected(plugin: "gcalendar" | "gmail"): boolean {
  try {
    const cliPath = `/opt/antigravity/bin/${plugin}`;
    if (!fs.existsSync(cliPath)) return false;
    const tokenPath =
      plugin === "gcalendar"
        ? process.env.GCALENDAR_TOKEN_FILE ||
          "/opt/antigravity/tokens/gcalendar/token.json"
        : process.env.GMAIL_TOKEN_FILE ||
          "/opt/antigravity/tokens/gmail/token.json";
    return fs.existsSync(tokenPath) && fs.statSync(tokenPath).size > 0;
  } catch {
    return false;
  }
}

export function getEnvConfig(): EnvConfig {
  const geminiKeys = Array.from(
    new Set(
      [process.env.GEMINI_KEY, process.env.GEMINI_APIKEY]
        .map((v) => (v || "").trim())
        .filter(Boolean)
    )
  );
  return {
    geminiKey: geminiKeys[0] || "",
    geminiKeys,
    geminiModel: (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim(),
    elevenLabsKey: (process.env.ELEVENLABS_KEY || process.env.ELEVENLABS_APIKEY || "").trim(),
    voiceId: (process.env.VOICE_ID || process.env.ULTRON_VOICE || "JBFqnCBsd6RMkjVDRZzb").trim(),
    elevenLabsModel: (process.env.ELEVENLABS_MODEL_ID || "eleven_multilingual_v2").trim(),
    youtubeApiKey: (process.env.YOUTUBE_API_KEY || "").trim(),
    youtubeChannelId: (process.env.YOUTUBE_CHANNEL_ID || "").trim(),
    youtubeAccessToken: (process.env.YOUTUBE_ACCESS_TOKEN || "").trim(),
    googleCalendarAccessToken: (process.env.GOOGLE_CALENDAR_ACCESS_TOKEN || "").trim(),
    googleGmailAccessToken: (process.env.GOOGLE_GMAIL_ACCESS_TOKEN || "").trim(),
    googleClientId: (process.env.GOOGLE_CLIENT_ID || "").trim(),
    googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET || "").trim(),
    googleRefreshToken: (process.env.GOOGLE_REFRESH_TOKEN || "").trim(),
    googleServiceAccountEmail: (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || "").trim(),
    googlePrivateKey: (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim(),
    googleCalendarId: (process.env.GOOGLE_CALENDAR_ID || "primary").trim(),
    kvRestApiUrl: (process.env.KV_REST_API_URL || "").trim().replace(/\/$/, ""),
    kvRestApiToken: (process.env.KV_REST_API_TOKEN || "").trim(),
  };
}

export function getPublicStatus(): PublicSystemStatus {
  const cfg = getEnvConfig();
  const hasYoutube =
    Boolean(cfg.youtubeAccessToken) ||
    Boolean(cfg.youtubeApiKey && cfg.youtubeChannelId);
  const hasGoogleCalendar =
    isPluginCliConnected("gcalendar") ||
    Boolean(cfg.googleCalendarAccessToken) ||
    Boolean(cfg.googleClientId && cfg.googleClientSecret && cfg.googleRefreshToken) ||
    Boolean(cfg.googleServiceAccountEmail && cfg.googlePrivateKey);
  const hasGmail =
    isPluginCliConnected("gmail") ||
    Boolean(cfg.googleGmailAccessToken) ||
    Boolean(cfg.googleClientId && cfg.googleClientSecret && cfg.googleRefreshToken);

  const memoryBackend: PublicSystemStatus["memory"]["backend"] =
    cfg.kvRestApiUrl && cfg.kvRestApiToken
      ? "vercel_kv"
      : process.env.VERCEL
        ? "tmp_json"
        : "local_json";

  return {
    gemini: {
      configured: Boolean(cfg.geminiKey),
      model: cfg.geminiModel,
    },
    elevenLabs: {
      configured: Boolean(cfg.elevenLabsKey),
      voiceConfigured: Boolean(cfg.voiceId),
      model: cfg.elevenLabsModel,
    },
    youtube: {
      configured: hasYoutube,
      mode: hasYoutube ? "live_api" : "sandbox_preview",
    },
    calendar: {
      configured: hasGoogleCalendar,
      mode: hasGoogleCalendar ? "google_calendar" : "local_vault",
    },
    mail: {
      configured: hasGmail,
      mode: hasGmail ? "gmail_api" : "local_vault",
    },
    memory: {
      backend: memoryBackend,
    },
    stocks: {
      provider: "yahoo_finance",
      mode: "live",
    },
  };
}
