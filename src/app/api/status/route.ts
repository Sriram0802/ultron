import { NextResponse } from "next/server";
import { getPublicStatus } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(getPublicStatus(), {
    headers: { "Cache-Control": "no-store" },
  });
}
