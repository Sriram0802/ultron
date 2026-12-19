import { NextRequest, NextResponse } from "next/server";
import { deleteMemory, listMemories, saveMemory } from "@/lib/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const memories = await listMemories();
    return NextResponse.json(
      { memories },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to read memory." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { fact?: unknown; category?: unknown };
    const fact = typeof body.fact === "string" ? body.fact : "";
    const category = typeof body.category === "string" ? body.category : "general";

    if (!fact.trim()) {
      return NextResponse.json(
        { error: "Missing 'fact' string." },
        { status: 400 }
      );
    }

    const saved = await saveMemory(fact, category);
    const memories = await listMemories();
    return NextResponse.json(
      { ...saved, memories },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save memory." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const urlId = req.nextUrl.searchParams.get("id") || "";
    let bodyQuery = "";
    if (!urlId) {
      const body = (await req.json().catch(() => ({}))) as { idOrQuery?: unknown };
      if (typeof body.idOrQuery === "string") {
        bodyQuery = body.idOrQuery;
      }
    }

    const target = urlId || bodyQuery;
    if (!target.trim()) {
      return NextResponse.json(
        { error: "Provide ?id=... or { idOrQuery } to delete a memory." },
        { status: 400 }
      );
    }

    const result = await deleteMemory(target);
    const memories = await listMemories();
    return NextResponse.json(
      { ...result, memories },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete memory." },
      { status: 500 }
    );
  }
}
