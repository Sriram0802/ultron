# ULTRON — Personal Voice AI Command Core

**Ultron** is a dark-red futuristic personal voice AI assistant built with **Next.js (App Router)**, **TypeScript**, **Gemini tool calling**, **ElevenLabs TTS**, **Web Speech API**, and **persistent Long-Term Memory**.

---

## Key Capabilities

- **Audio-Reactive Crimson Core (`<canvas>`)**: 60fps high-DPI core with outer azimuth rings, counter-rotating containment arcs, plasma corona filaments, and acoustic shockwaves that pulse in real time with Web Audio FFT speech energy (`AnalyserNode`) or synchronized browser TTS fallback.
- **Voice Activation**:
  - **Wake Phrase**: Hands-free continuous `"Hey Ultron"` detection via the browser Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`), automatically paused while Ultron speaks to eliminate acoustic echo.
  - **Push-to-Talk**: Press and hold the **Hold Push-to-Talk** button or hold the **`Space`** key anywhere outside text inputs.
- **Gemini Function-Calling Brain**: Server-side multi-round tool loop (`src/lib/gemini.ts`) preserving Gemini `thoughtSignature` parts verbatim across tool responses, with automatic model fallback (`gemini-3.5-flash-lite` → `gemini-3-flash-preview` → `gemini-3.1-flash-lite` → `gemini-flash-lite-latest`).
- **ElevenLabs Neural TTS**: Server route `POST /api/tts` calls ElevenLabs Text-to-Speech and streams `audio/mpeg` to Web Audio API. If an ElevenLabs key is absent or lacks `text_to_speech` permission, the UI displays a clear voice diagnostic and automatically falls back to browser `speechSynthesis` with core pulsing preserved.
- **Integrated Tools**:
  - **Long-Term Memory** (`save_memory`, `list_memories`, `delete_memory`): Stores personal facts about you and injects them into Ultron's system prompt on **every** turn. Backed by `./data/memory.json` locally, `/tmp/ultron-memory.json` or **Upstash / Vercel KV** in serverless environments, and mirrored in browser `localStorage`.
  - **YouTube Data API v3** (`youtube_channel_stats`, `youtube_latest_comments`, `youtube_upload_ideas`): Pulls live channel subscribers, views, recent uploads, and viewer comments (or sandbox preview when unconfigured) and generates memory-personalized video concepts.
  - **Google Calendar v3** (`calendar_list_meetings`, `calendar_create_meeting`): Lists and creates upcoming meetings using OAuth2, Service Account JWT, or direct access token — with an automatic local calendar vault fallback (`data/calendar.json`) when credentials are omitted.
  - **Gmail / Mail API v1** (`gmail_list_messages`, `gmail_read_message`, `gmail_send_email`): Lists/searches emails, reads full messages, and sends or drafts replies via Gmail OAuth2 (`GOOGLE_GMAIL_ACCESS_TOKEN` or shared `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_REFRESH_TOKEN`) — with an automatic local mail vault fallback (`data/mail.json`) when unconfigured.
  - **Live Stock Quote + Short Analysis** (`get_stock_quote`): Retrieves live market telemetry from Yahoo Finance, calculates 1D/1M performance, 5-day & 20-day SMAs, 30-day annualized volatility, and 52-week range position, with an explicit informational-only disclaimer.

---

## Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   ```bash
   cp .env.example .env.local
   ```
   Fill in at least `GEMINI_KEY` (required) and `ELEVENLABS_KEY` + `VOICE_ID` (for ElevenLabs voice output; ensure your ElevenLabs API key includes the `text_to_speech` permission).

3. **Start the development server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in a Chromium-based browser (Chrome/Edge recommended for Web Speech API microphone features).

4. **Build for production**:
   ```bash
   npm run build
   npm start
   ```

---

## Deploying to Vercel

[![Import & Deploy on Vercel](https://vercel.com/button)](https://vercel.com/new/import?s=https%3A%2F%2Fgithub.com%2FSriram0802%2Fultron)

1. Click **[Deploy on Vercel](https://vercel.com/new/import?s=https%3A%2F%2Fgithub.com%2FSriram0802%2Fultron)** (or push this directory to a GitHub/GitLab/Bitbucket repository / run `npx vercel`).
2. In **Vercel Project Settings → Environment Variables**, configure:
   - `GEMINI_KEY` (required)
   - `ELEVENLABS_KEY` and `VOICE_ID` (for ElevenLabs TTS)
   - Optional: `YOUTUBE_API_KEY`, `YOUTUBE_CHANNEL_ID`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`
   - Optional (recommended for durable server-side Long-Term Memory across cold starts): `KV_REST_API_URL` and `KV_REST_API_TOKEN` (from Upstash Redis / Vercel Marketplace)
3. Deploy! Because Vercel serves over **HTTPS**, browser microphone permissions for `"Hey Ultron"` and Push-to-Talk work out of the box in production.

---

## Architecture Overview

```text
src/
├── app/
│   ├── api/
│   │   ├── chat/route.ts      # Gemini multi-turn tool-calling endpoint
│   │   ├── memory/route.ts    # Long-Term Memory CRUD (GET/POST/DELETE)
│   │   ├── status/route.ts    # Safe boolean subsystem readiness flags
│   │   └── tts/route.ts       # ElevenLabs TTS proxy + diagnostics
│   ├── globals.css            # Obsidian & crimson Vanilla CSS design tokens
│   ├── layout.tsx             # Chakra Petch, Inter, JetBrains Mono fonts
│   └── page.tsx               # Main Ultron Command Core interface
├── components/
│   ├── MemoryPanel.tsx        # Long-Term Memory sidebar UI
│   ├── ToolTraceCard.tsx      # Inline cards for Stocks, YouTube, Calendar & Memory
│   └── UltronCore.tsx         # 60fps audio-reactive canvas core
├── hooks/
│   ├── useUltronAudio.ts      # Web Audio AnalyserNode + ElevenLabs/browser TTS
│   └── useVoiceController.ts  # "Hey Ultron" wake detection + Push-to-Talk
└── lib/
    ├── env.ts                 # Env resolver & safe status reporter
    ├── gemini.ts              # Gemini REST client + tool-calling loop
    ├── memory.ts              # KV / local JSON / /tmp memory engine
    ├── speechText.ts          # Markdown-to-speech sanitizer
    └── tools/                 # Memory, Stock, YouTube, Calendar tool modules
```

> **Note**: Stock quote data and quantitative technical metrics are strictly for informational purposes and do not constitute financial or investment advice.
