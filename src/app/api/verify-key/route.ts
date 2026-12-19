import { NextRequest, NextResponse } from "next/server";
import { cleanEnv, getEnvConfig } from "@/lib/env";
import { verifyGeminiKey } from "@/lib/gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      geminiKey?: unknown;
    };
    const customKey =
      typeof body.geminiKey === "string" ? cleanEnv(body.geminiKey) : "";

    if (customKey) {
      const check = await verifyGeminiKey(customKey);
      return NextResponse.json(
        { ...check, source: "custom" as const },
        {
          status: check.ok ? 200 : 400,
          headers: { "Cache-Control": "no-store" },
        }
      );
    }

    const cfg = getEnvConfig();
    if (cfg.geminiKeys.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          source: "server" as const,
          error:
            "No Gemini API key found in server environment variables. Add GEMINI_KEY in Vercel and redeploy, or paste it below.",
        },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    let lastError = "Unable to verify server Gemini key.";
    for (const key of cfg.geminiKeys) {
      const check = await verifyGeminiKey(key);
      if (check.ok) {
        return NextResponse.json(
          { ...check, source: "server" as const },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
      lastError = check.error || lastError;
    }

    return NextResponse.json(
      { ok: false, source: "server" as const, error: lastError },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        source: "server" as const,
        error: err instanceof Error ? err.message : "Key verification failed.",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
