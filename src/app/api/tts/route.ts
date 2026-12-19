import { NextRequest, NextResponse } from "next/server";
import { cleanEnv, getEnvConfig } from "@/lib/env";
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
    const overrideKey = cleanEnv(req.headers.get("x-ultron-elevenlabs-key"));
    const overrideVoice = cleanEnv(req.headers.get("x-ultron-voice-id"));
    const effectiveKeys = Array.from(
      new Set([overrideKey, ...cfg.elevenLabsKeys].filter(Boolean))
    );
    const voiceId = overrideVoice || cfg.voiceId;

    if (effectiveKeys.length === 0) {
      return NextResponse.json(
        {
          error: "ElevenLabs API key not configured.",
          code: "missing_api_key",
          detail:
            "Set ELEVENLABS_KEY (and VOICE_ID) in your environment or Systems → API Keys to enable ElevenLabs synthesis.",
          fallback: "browser_tts",
        },
        { status: 503 }
      );
    }

    const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(
      voiceId
    )}`;

    let lastCode = "unknown";
    let lastDetail = "ElevenLabs synthesis unavailable.";

    for (const apiKey of effectiveKeys) {
      const upstream = await fetch(url, {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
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

      if (upstream.ok) {
        const audioBuffer = await upstream.arrayBuffer();
        return new NextResponse(audioBuffer, {
          status: 200,
          headers: {
            "Content-Type": "audio/mpeg",
            "Cache-Control": "no-store",
          },
        });
      }

      lastCode = `http_${upstream.status}`;
      lastDetail = `ElevenLabs returned HTTP ${upstream.status}.`;
      try {
        const errJson = (await upstream.json()) as {
          detail?: { status?: string; message?: string } | string;
        };
        if (typeof errJson.detail === "string") {
          lastDetail = errJson.detail;
        } else if (errJson.detail && typeof errJson.detail === "object") {
          lastCode = errJson.detail.status || lastCode;
          lastDetail = errJson.detail.message || lastDetail;
        }
      } catch {
        // preserve status fallback message
      }

      if (upstream.status !== 401 && upstream.status !== 403) {
        break;
      }
    }

    return NextResponse.json(
      {
        error: "ElevenLabs TTS unavailable.",
        code: lastCode,
        detail: lastDetail,
        fallback: "browser_tts",
      },
      { status: 502 }
    );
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
