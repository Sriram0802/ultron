import { NextRequest, NextResponse } from "next/server";
import { cleanEnv } from "@/lib/env";
import { runUltronChat, type ChatTurnMessage } from "@/lib/gemini";
import type { MemoryFact } from "@/lib/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      messages?: unknown;
      clientMemories?: unknown;
    };

    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return NextResponse.json(
        { error: "Request body must include a non-empty 'messages' array." },
        { status: 400 }
      );
    }

    const messages: ChatTurnMessage[] = body.messages
      .filter(
        (m): m is ChatTurnMessage =>
          Boolean(m) &&
          typeof m === "object" &&
          ((m as ChatTurnMessage).role === "user" ||
            (m as ChatTurnMessage).role === "assistant") &&
          typeof (m as ChatTurnMessage).content === "string" &&
          (m as ChatTurnMessage).content.trim().length > 0
      )
      .map((m) => ({
        role: m.role,
        content: m.content.trim(),
      }));

    if (messages.length === 0) {
      return NextResponse.json(
        { error: "No valid messages found in request." },
        { status: 400 }
      );
    }

    const clientMemories = Array.isArray(body.clientMemories)
      ? (body.clientMemories as MemoryFact[])
      : undefined;
    const overrideGeminiKey = cleanEnv(req.headers.get("x-ultron-gemini-key"));

    const result = await runUltronChat({
      messages,
      clientMemories,
      ...(overrideGeminiKey ? { overrideGeminiKey } : {}),
    });
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unexpected error in Ultron chat brain.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
