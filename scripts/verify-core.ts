import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { runUltronChat } from "../src/lib/gemini";
import { listMemories } from "../src/lib/memory";
import { POST as chatPost } from "../src/app/api/chat/route";
import { POST as ttsPost } from "../src/app/api/tts/route";
import { GET as statusGet } from "../src/app/api/status/route";
import { GET as memoryGet } from "../src/app/api/memory/route";

async function main() {
  console.log("1. Checking /api/status (no secrets exposed)...");
  const statusRes = await statusGet();
  const statusJson = (await statusRes.json()) as Record<string, unknown>;
  const serializedStatus = JSON.stringify(statusJson);
  for (const envName of ["GEMINI_APIKEY", "ELEVENLABS_APIKEY", "ULTRON_VOICE"]) {
    const val = process.env[envName];
    if (val) {
      assert(!serializedStatus.includes(val), `Secret ${envName} leaked in status!`);
    }
  }
  console.log("   Status:", serializedStatus);

  console.log("2. Testing Long-Term Memory save via Gemini tool calling...");
  const saveTurn = await runUltronChat({
    messages: [
      {
        role: "user",
        content:
          "Please remember this exact fact about me: My favorite language is Rust and my studio codename is Crimson Forge.",
      },
    ],
  });
  assert(
    saveTurn.toolTraces.some((t) => t.name === "save_memory"),
    "Expected Gemini to invoke save_memory"
  );
  const storedAfterSave = await listMemories();
  assert(
    storedAfterSave.some(
      (m) =>
        m.fact.toLowerCase().includes("rust") ||
        m.fact.toLowerCase().includes("crimson forge")
    ),
    "Expected saved fact in memory store"
  );
  console.log("   Saved memories count:", storedAfterSave.length);

  console.log("3. Testing stateless recall in a fresh chat session via POST /api/chat...");
  const recallReq = new NextRequest("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [
        {
          role: "user",
          content: "What is my favorite programming language and studio codename?",
        },
      ],
    }),
  });
  const recallRes = await chatPost(recallReq);
  assert.equal(recallRes.status, 200);
  const recallJson = (await recallRes.json()) as {
    reply: string;
    modelUsed: string;
  };
  console.log("   Recall reply:", recallJson.reply);
  assert(
    recallJson.reply.toLowerCase().includes("rust") &&
      recallJson.reply.toLowerCase().includes("crimson forge"),
    "Expected fresh chat to recall stored memory facts"
  );

  console.log("4. Testing Stock Quote + Short Analysis via Gemini...");
  const stockTurn = await runUltronChat({
    messages: [
      {
        role: "user",
        content: "Give me the live stock quote and short analysis for AAPL.",
      },
    ],
  });
  const stockTrace = stockTurn.toolTraces.find((t) => t.name === "get_stock_quote");
  assert(stockTrace, "Expected get_stock_quote tool call");
  const stockData = stockTrace.result as {
    symbol?: string;
    price?: number;
    disclaimer?: string;
    shortAnalysis?: string;
  };
  assert.equal(stockData.symbol, "AAPL");
  assert(typeof stockData.price === "number" && stockData.price > 0);
  assert(
    typeof stockData.disclaimer === "string" &&
      stockData.disclaimer.toLowerCase().includes("not financial"),
    "Expected informational disclaimer"
  );
  console.log("   AAPL price:", stockData.price, "| model:", stockTurn.modelUsed);

  console.log("5. Testing YouTube Stats, Comments & Upload Ideas via Gemini...");
  const ytTurn = await runUltronChat({
    messages: [
      {
        role: "user",
        content:
          "Fetch my YouTube channel stats, latest comments, and suggest 2 upload ideas.",
      },
    ],
  });
  const ytTools = new Set(ytTurn.toolTraces.map((t) => t.name));
  assert(ytTools.has("youtube_channel_stats"), "Expected youtube_channel_stats");
  assert(ytTools.has("youtube_latest_comments"), "Expected youtube_latest_comments");
  assert(ytTools.has("youtube_upload_ideas"), "Expected youtube_upload_ideas");
  console.log("   YouTube tools invoked:", Array.from(ytTools));

  const statusTyped = statusJson as {
    calendar?: { mode?: string };
    mail?: { mode?: string };
  };
  const liveCalendar = statusTyped.calendar?.mode === "google_calendar";
  const liveMail = statusTyped.mail?.mode === "gmail_api";
  console.log("   Live modes -> calendar:", liveCalendar, "| mail:", liveMail);

  console.log("6. Testing Calendar Meetings via Gemini...");
  const calTurn = await runUltronChat({
    messages: [
      {
        role: "user",
        content: liveCalendar
          ? "List my next 3 upcoming calendar events."
          : "Schedule a meeting titled 'Ultron Core Sync' for tomorrow at 15:00 UTC for 30 minutes, then list my upcoming meetings.",
      },
    ],
  });
  const calTools = new Set(calTurn.toolTraces.map((t) => t.name));
  if (liveCalendar) {
    const listTrace = calTurn.toolTraces.find((t) => t.name === "calendar_list_meetings");
    assert(listTrace, "Expected calendar_list_meetings on live Google Calendar");
    const listRes = listTrace.result as { mode?: string };
    assert.equal(listRes.mode, "google_calendar", "Expected live google_calendar mode");
  } else {
    assert(calTools.has("calendar_create_meeting"), "Expected calendar_create_meeting");
  }
  console.log("   Calendar tools invoked:", Array.from(calTools));

  console.log("7. Testing Mail / Gmail via Gemini...");
  const mailTurn = await runUltronChat({
    messages: [
      {
        role: "user",
        content: liveMail
          ? "List my latest 3 emails from my inbox."
          : "List my latest emails, then save a draft email to partnerships@aistudiolab.example with subject 'Re: Sponsorship' saying 'Thanks, let us talk next week.'",
      },
    ],
  });
  const mailTools = new Set(mailTurn.toolTraces.map((t) => t.name));
  assert(mailTools.has("gmail_list_messages"), "Expected gmail_list_messages");
  if (liveMail) {
    const mailTrace = mailTurn.toolTraces.find((t) => t.name === "gmail_list_messages");
    const mailRes = mailTrace?.result as { mode?: string };
    assert.equal(mailRes.mode, "gmail_api", "Expected live gmail_api mode");
  } else {
    assert(mailTools.has("gmail_send_email"), "Expected gmail_send_email");
  }
  console.log("   Mail tools invoked:", Array.from(mailTools));

  console.log("8. Testing /api/tts endpoint & diagnostic fallback behavior...");
  const ttsReq = new NextRequest("http://localhost/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "**Systems online.** Check `AAPL`." }),
  });
  const ttsRes = await ttsPost(ttsReq);
  const ttsBodyText = await ttsRes.text();
  for (const envName of [
    "GEMINI_APIKEY",
    "ELEVENLABS_KEY",
    "ELEVENLABS_APIKEY",
    "ULTRON_VOICE",
    "YOUTUBE_API_KEY",
  ]) {
    const val = process.env[envName];
    if (val) {
      assert(!ttsBodyText.includes(val), `Secret ${envName} leaked in TTS response!`);
    }
  }
  console.log("   /api/tts status:", ttsRes.status, "content-type:", ttsRes.headers.get("content-type"));

  console.log("9. Checking /api/memory GET & resetting test data files cleanly...");
  const memRes = await memoryGet();
  assert.equal(memRes.status, 200);

  // Clean up test data files so the user starts with a clean slate
  const dataDir = path.join(process.cwd(), "data");
  await fs.rm(path.join(dataDir, "memory.json"), { force: true });
  await fs.rm(path.join(dataDir, "calendar.json"), { force: true });
  await fs.rm(path.join(dataDir, "mail.json"), { force: true });

  console.log("ALL BACKEND & TOOL INTEGRATION CHECKS PASSED!");
}

main().catch((err) => {
  console.error("VERIFICATION FAILED:", err);
  process.exit(1);
});
