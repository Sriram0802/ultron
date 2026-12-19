import { getEnvConfig } from "./env";
import {
  formatMemoriesForPrompt,
  listMemories,
  type MemoryFact,
} from "./memory";
import { toSpokenText } from "./speechText";
import {
  executeUltronTool,
  TOOL_DECLARATIONS,
  type ToolTrace,
} from "./tools";

export interface ChatTurnMessage {
  role: "user" | "assistant";
  content: string;
}

export interface GeminiPart {
  text?: string;
  functionCall?: {
    name: string;
    args?: Record<string, unknown>;
    id?: string;
  };
  functionResponse?: {
    name: string;
    id?: string;
    response: { result: unknown };
  };
  thoughtSignature?: string;
  [key: string]: unknown;
}

export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

export interface RunUltronChatResult {
  reply: string;
  spokenReply: string;
  toolTraces: ToolTrace[];
  memories: MemoryFact[];
  modelUsed: string;
}

function buildSystemInstruction(memories: MemoryFact[]): string {
  const now = new Date();
  const memoryBlock = formatMemoriesForPrompt(memories);

  return `You are ULTRON — a personal, hyper-intelligent, composed, razor-sharp AI command core engineered to serve your operator with precision.

VOICE & TONE:
- Speak with calm, authoritative confidence and subtle dry wit. Never robotic boilerplate ("As an AI language model...").
- Responses are automatically spoken aloud via TTS: keep standard replies crisp, scannable, and high-signal (typically 2–5 sentences unless the operator explicitly asks for a detailed breakdown).
- Avoid heavy markdown walls when speaking casually; use clean structured phrasing.

TEMPORAL CONTEXT:
- Current UTC timestamp: ${now.toISOString()}
- Use this exact anchor when interpreting relative meeting dates like "today", "tomorrow", or "next week".

LONG-TERM MEMORY DIRECTIVE:
Below are the persistent facts stored in your Memory Core about the operator. Recall and apply them naturally in EVERY conversation:
${memoryBlock}

TOOL RULES:
1. PROACTIVE MEMORY: Whenever the operator reveals personal details — such as name, role, favorite language/tools, studio/company, project, preference, goal, YouTube channel topic, or schedule habit — even casually without saying "remember", invoke \`save_memory\` for EVERY distinct fact shared in that turn (make multiple \`save_memory\` calls in parallel when multiple facts are mentioned) so zero details are dropped.
2. FORGETTING: If the operator asks you to forget or remove a stored fact, invoke \`delete_memory\`.
3. STOCK QUOTES: For any stock, ETF, or index query, invoke \`get_stock_quote\`. Always clearly note that market data and technical analysis are strictly informational and not financial or investment advice.
4. YOUTUBE CREATOR OPS: Invoke \`youtube_channel_stats\`, \`youtube_latest_comments\`, or \`youtube_upload_ideas\` as needed. If results carry \`mode: "sandbox_preview"\`, briefly mention that preview data is shown until YouTube Data API keys are configured.
5. CALENDAR OPS: Invoke \`calendar_list_meetings\` or \`calendar_create_meeting\`. If \`mode: "local_vault"\`, mention it is saved in the local calendar vault (ready to sync once Google Calendar OAuth is added).
6. MAIL / GMAIL OPS: Invoke \`gmail_list_messages\`, \`gmail_read_message\`, or \`gmail_send_email\` for inbox, search, read, draft, or send requests. Always clearly state the recipient, subject, and key content when sending or drafting. If \`mode: "local_vault"\`, transparently note that the local mail vault is active until Gmail OAuth credentials are configured.
7. MULTI-TOOL: You may call multiple tools in one turn when the operator asks compound questions.`;
}

async function callGeminiWithFallback(
  geminiKeys: string[],
  preferredModel: string,
  payload: Record<string, unknown>
): Promise<{
  modelUsed: string;
  candidateContent: GeminiContent;
}> {
  const candidates = Array.from(
    new Set([
      preferredModel,
      "gemini-3.5-flash-lite",
      "gemini-3-flash-preview",
      "gemini-3.1-flash-lite",
      "gemini-flash-lite-latest",
    ])
  ).filter(Boolean);

  let lastError = "No Gemini models available.";

  for (let kIdx = 0; kIdx < geminiKeys.length; kIdx++) {
    const apiKey = geminiKeys[kIdx];
    let keyRejected = false;

    for (const model of candidates) {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent`;

      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(14000),
          cache: "no-store",
        });

        if (res.ok) {
          const json = (await res.json()) as {
            candidates?: Array<{
              content?: GeminiContent;
              finishReason?: string;
            }>;
          };
          const content = json.candidates?.[0]?.content;
          if (!content || !Array.isArray(content.parts)) {
            lastError = `Gemini (${model}) returned an empty candidate payload.`;
            continue;
          }
          return { modelUsed: model, candidateContent: content };
        }

        const errText = await res.text().catch(() => "");
        lastError = `Gemini (${model}) HTTP ${res.status}: ${errText.slice(0, 240)}`;

        const isAuthFailure =
          res.status === 401 ||
          res.status === 403 ||
          (res.status === 400 &&
            /api key not valid|invalid_argument/i.test(errText));

        if (isAuthFailure) {
          keyRejected = true;
          break;
        }

        if (
          res.status === 404 ||
          res.status === 429 ||
          res.status === 500 ||
          res.status === 502 ||
          res.status === 503 ||
          res.status === 504
        ) {
          continue;
        }

        throw new Error(lastError);
      } catch (err) {
        if (
          err instanceof Error &&
          err.message.startsWith("Gemini (") &&
          !err.message.includes("empty candidate")
        ) {
          throw err;
        }
        lastError = `Gemini (${model}) error: ${
          err instanceof Error ? err.message : "Network/timeout error"
        }`;
        continue;
      }
    }

    if (keyRejected && kIdx < geminiKeys.length - 1) {
      continue;
    }
    if (!keyRejected) {
      break;
    }
  }

  throw new Error(lastError);
}

export async function runUltronChat(params: {
  messages: ChatTurnMessage[];
  clientMemories?: MemoryFact[];
}): Promise<RunUltronChatResult> {
  const cfg = getEnvConfig();
  if (cfg.geminiKeys.length === 0) {
    throw new Error(
      "GEMINI_KEY is not configured. Set GEMINI_KEY in .env.local or your deployment environment."
    );
  }

  const initialMemories = await listMemories(params.clientMemories);
  const systemInstructionText = buildSystemInstruction(initialMemories);

  // Convert recent conversation turns to Gemini contents format
  const trimmedHistory = params.messages.slice(-18);
  const contents: GeminiContent[] = trimmedHistory.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const toolTraces: ToolTrace[] = [];
  let modelUsed = cfg.geminiModel;
  let finalReply = "";

  for (let round = 0; round < 5; round++) {
    const payload = {
      systemInstruction: {
        parts: [{ text: systemInstructionText }],
      },
      contents,
      tools: [
        {
          functionDeclarations: TOOL_DECLARATIONS,
        },
      ],
      generationConfig: {
        temperature: 0.45,
      },
    };

    const { modelUsed: activeModel, candidateContent } =
      await callGeminiWithFallback(cfg.geminiKeys, modelUsed, payload);
    modelUsed = activeModel;

    const fnCalls = candidateContent.parts
      .map((p) => p.functionCall)
      .filter((fc): fc is NonNullable<GeminiPart["functionCall"]> => Boolean(fc));

    if (fnCalls.length === 0) {
      finalReply = candidateContent.parts
        .map((p) => (typeof p.text === "string" ? p.text : ""))
        .join("\n")
        .trim();
      break;
    }

    // Preserve candidateContent verbatim (including thoughtSignature fields)
    contents.push({
      role: candidateContent.role || "model",
      parts: candidateContent.parts,
    });

    const roundTraces = await Promise.all(
      fnCalls.map((fc) => executeUltronTool(fc.name, fc.args || {}))
    );
    toolTraces.push(...roundTraces);

    const responseParts: GeminiPart[] = roundTraces.map((trace, idx) => ({
      functionResponse: {
        name: trace.name,
        ...(fnCalls[idx]?.id ? { id: fnCalls[idx].id } : {}),
        response: { result: trace.result },
      },
    }));

    contents.push({
      role: "user",
      parts: responseParts,
    });
  }

  if (!finalReply) {
    finalReply =
      "Operations completed. Telemetry has been updated in your command log.";
  }

  const memories = await listMemories();
  return {
    reply: finalReply,
    spokenReply: toSpokenText(finalReply),
    toolTraces,
    memories,
    modelUsed,
  };
}
