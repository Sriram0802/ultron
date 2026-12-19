import { toolDeleteMemory, toolListMemories, toolSaveMemory } from "./memoryTools";
import { toolGetStockQuote } from "./stockTools";
import {
  toolYoutubeChannelStats,
  toolYoutubeLatestComments,
  toolYoutubeUploadIdeas,
} from "./youtubeTools";
import {
  toolCalendarCreateMeeting,
  toolCalendarListMeetings,
} from "./calendarTools";
import {
  toolGmailListMessages,
  toolGmailReadMessage,
  toolGmailSendEmail,
} from "./mailTools";

export interface ToolTrace {
  name: string;
  args: Record<string, unknown>;
  result: unknown;
  durationMs: number;
}

export const TOOL_DECLARATIONS = [
  {
    name: "save_memory",
    description:
      "Save a distinct personal fact, preference, name, programming language, goal, work context, schedule habit, or YouTube detail about the user into persistent Long-Term Memory. Call once per distinct fact if the user shares multiple facts at once.",
    parameters: {
      type: "OBJECT",
      properties: {
        fact: {
          type: "STRING",
          description:
            "Concise, standalone third-person or factual statement about the user (e.g., 'User builds AI projects in TypeScript' or 'User prefers concise briefings').",
        },
        category: {
          type: "STRING",
          description:
            "One of: identity, preference, work, schedule, goal, youtube, general",
        },
      },
      required: ["fact"],
    },
  },
  {
    name: "list_memories",
    description:
      "Retrieve all facts currently stored in Long-Term Memory about the user.",
    parameters: {
      type: "OBJECT",
      properties: {},
    },
  },
  {
    name: "delete_memory",
    description:
      "Remove a stored memory fact by its ID or matching text when the user asks Ultron to forget something.",
    parameters: {
      type: "OBJECT",
      properties: {
        idOrQuery: {
          type: "STRING",
          description: "Exact memory ID or keyword phrase matching the fact to forget.",
        },
      },
      required: ["idOrQuery"],
    },
  },
  {
    name: "get_stock_quote",
    description:
      "Fetch a live stock quote and short quantitative technical analysis (price, daily/monthly return, 5-day & 20-day SMAs, 30-day volatility, 52-week range position) for informational purposes only.",
    parameters: {
      type: "OBJECT",
      properties: {
        symbol: {
          type: "STRING",
          description: "Stock or market index ticker symbol such as AAPL, NVDA, MSFT, TSLA, or ^GSPC.",
        },
      },
      required: ["symbol"],
    },
  },
  {
    name: "youtube_channel_stats",
    description:
      "Fetch YouTube channel subscriber count, total views, video count, and recent uploads via YouTube Data API (or sandbox preview when unconfigured).",
    parameters: {
      type: "OBJECT",
      properties: {
        channelId: {
          type: "STRING",
          description: "Optional YouTube channel ID (UC...) or @handle override.",
        },
      },
    },
  },
  {
    name: "youtube_latest_comments",
    description:
      "Fetch the latest comments on the user's YouTube channel via YouTube Data API.",
    parameters: {
      type: "OBJECT",
      properties: {
        maxResults: {
          type: "INTEGER",
          description: "Number of recent comments to return (1 to 15, default 5).",
        },
        channelId: {
          type: "STRING",
          description: "Optional YouTube channel ID override.",
        },
      },
    },
  },
  {
    name: "youtube_upload_ideas",
    description:
      "Generate tailored YouTube upload ideas combining channel telemetry, recent viewer comments, and the user's Long-Term Memory facts.",
    parameters: {
      type: "OBJECT",
      properties: {
        nicheOrTopic: {
          type: "STRING",
          description: "Optional topic or focus niche for the video ideas.",
        },
        count: {
          type: "INTEGER",
          description: "Number of ideas to generate (1 to 5, default 3).",
        },
      },
    },
  },
  {
    name: "calendar_list_meetings",
    description:
      "List upcoming scheduled meetings and events from Google Calendar (or local calendar vault fallback).",
    parameters: {
      type: "OBJECT",
      properties: {
        timeMin: {
          type: "STRING",
          description: "Optional ISO-8601 start filter (defaults to current time).",
        },
        timeMax: {
          type: "STRING",
          description: "Optional ISO-8601 end filter.",
        },
        maxResults: {
          type: "INTEGER",
          description: "Max events to return (default 8).",
        },
      },
    },
  },
  {
    name: "calendar_create_meeting",
    description:
      "Create a new meeting or event in Google Calendar (or local calendar vault fallback).",
    parameters: {
      type: "OBJECT",
      properties: {
        summary: {
          type: "STRING",
          description: "Title/summary of the meeting.",
        },
        startIso: {
          type: "STRING",
          description:
            "Start date & time in ISO-8601 format (e.g., 2026-12-19T14:00:00-08:00).",
        },
        endIso: {
          type: "STRING",
          description: "Optional end date & time in ISO-8601 format.",
        },
        durationMinutes: {
          type: "INTEGER",
          description: "Meeting duration in minutes if endIso is omitted (default 30).",
        },
        description: {
          type: "STRING",
          description: "Optional meeting agenda or notes.",
        },
        attendees: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Optional list of attendee email addresses.",
        },
      },
      required: ["summary", "startIso"],
    },
  },
  {
    name: "gmail_list_messages",
    description:
      "Search or list recent emails from Gmail (or local mail vault fallback). Supports queries like 'is:unread', 'in:sent', 'in:drafts', or keyword/sender terms.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Optional Gmail search query (e.g., 'is:unread', 'sponsorship', 'vercel').",
        },
        maxResults: {
          type: "INTEGER",
          description: "Max emails to return (1 to 15, default 6).",
        },
      },
    },
  },
  {
    name: "gmail_read_message",
    description:
      "Read the full body and headers of a specific email message by ID (or subject snippet) from Gmail or local mail vault.",
    parameters: {
      type: "OBJECT",
      properties: {
        messageId: {
          type: "STRING",
          description: "Message ID returned by gmail_list_messages, or a matching subject phrase.",
        },
      },
      required: ["messageId"],
    },
  },
  {
    name: "gmail_send_email",
    description:
      "Send an email or save a draft via Gmail API (or local mail vault fallback). Prefer draftOnly=true when the user asks to draft or review before sending.",
    parameters: {
      type: "OBJECT",
      properties: {
        to: {
          type: "STRING",
          description: "Recipient email address.",
        },
        subject: {
          type: "STRING",
          description: "Email subject line.",
        },
        body: {
          type: "STRING",
          description: "Plain-text email body.",
        },
        draftOnly: {
          type: "BOOLEAN",
          description: "If true, save as a draft instead of sending immediately.",
        },
      },
      required: ["to", "subject", "body"],
    },
  },
];

export async function executeUltronTool(
  name: string,
  args: Record<string, unknown>
): Promise<ToolTrace> {
  const started = Date.now();
  let result: unknown;

  switch (name) {
    case "save_memory":
      result = await toolSaveMemory(args);
      break;
    case "list_memories":
      result = await toolListMemories();
      break;
    case "delete_memory":
      result = await toolDeleteMemory(args);
      break;
    case "get_stock_quote":
      result = await toolGetStockQuote(args);
      break;
    case "youtube_channel_stats":
      result = await toolYoutubeChannelStats(args);
      break;
    case "youtube_latest_comments":
      result = await toolYoutubeLatestComments(args);
      break;
    case "youtube_upload_ideas":
      result = await toolYoutubeUploadIdeas(args);
      break;
    case "calendar_list_meetings":
      result = await toolCalendarListMeetings(args);
      break;
    case "calendar_create_meeting":
      result = await toolCalendarCreateMeeting(args);
      break;
    case "gmail_list_messages":
      result = await toolGmailListMessages(args);
      break;
    case "gmail_read_message":
      result = await toolGmailReadMessage(args);
      break;
    case "gmail_send_email":
      result = await toolGmailSendEmail(args);
      break;
    default:
      result = { error: `Unknown tool: ${name}` };
  }

  return {
    name,
    args,
    result,
    durationMs: Date.now() - started,
  };
}
