import { NextRequest, NextResponse } from "next/server";
import { getEnvConfig } from "@/lib/env";
import { toSpokenText } from "@/lib/speechText";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { text?: unknown };
    const rawText = typeof body.text === "string" ? body.text : "";
    const spoken = toSpokenText(rawText);

    if (!spoken) {
      return NextResponse.json(
        { error: "Text cannot be empty for speech synthesis." },
        { status: 400 }
      );
    }

    const cfg = getEnvConfig();
    if (!cfg.elevenLabsKey) {
      return NextResponse.json(
        {
          error: "ElevenLabs API key not configured.",
          code: "missing_api_key",
          detail:
            "Set ELEVENLABS_KEY (and VOICE_ID) in your environment to enable ElevenLabs synthesis.",
          fallback: "browser_tts",
        },
        { status: 503 }
      );
    }

    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
      cfg.voiceId
    )}`;

    const upstream = await fetch(url, {
      method: "POST",
      headers: {
        "xi-api-key": cfg.elevenLabsKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: spoken,
        model_id: cfg.elevenLabsModel,
        voice_settings: {
          stability: 0.52,
          similarity_boost: 0.8,
          style: 0.35,
          use_speaker_boost: true,
        },
      }),
      signal: AbortSignal.timeout(20000),
      cache: "no-store",
    });

    if (!upstream.ok) {
      let code = `http_${upstream.status}`;
      let detail = `ElevenLabs returned HTTP ${upstream.status}.`;
      try {
        const errJson = (await upstream.json()) as {
          detail?: { status?: string; message?: string } | string;
        };
        if (typeof errJson.detail === "string") {
          detail = errJson.detail;
        } else if (errJson.detail && typeof errJson.detail === "object") {
          code = errJson.detail.status || code;
          detail = errJson.detail.message || detail;
        }
      } catch {
        // preserve status fallback message
      }

      return NextResponse.json(
        {
          error: "ElevenLabs TTS unavailable.",
          code,
          detail,
          fallback: "browser_tts",
        },
        { status: 502 }
      );
    }

    const audioBuffer = await upstream.arrayBuffer();
    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: "ElevenLabs synthesis request failed.",
        code: "network_error",
        detail: err instanceof Error ? err.message : "Unknown error",
        fallback: "browser_tts",
      },
      { status: 502 }
    );
  }
}
