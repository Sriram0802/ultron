import { getEnvConfig } from "../env";
import { listMemories } from "../memory";

export interface YouTubeVideoSummary {
  videoId: string;
  title: string;
  publishedAt: string;
}

export interface YouTubeChannelStatsResult {
  mode: "live_api" | "sandbox_preview";
  channelId: string;
  title: string;
  customUrl?: string;
  subscribers: number;
  totalViews: number;
  videoCount: number;
  recentUploads: YouTubeVideoSummary[];
  note?: string;
}

export interface YouTubeCommentItem {
  commentId: string;
  author: string;
  text: string;
  likeCount: number;
  publishedAt: string;
  videoId?: string;
}

export interface YouTubeCommentsResult {
  mode: "live_api" | "sandbox_preview";
  channelId: string;
  comments: YouTubeCommentItem[];
  note?: string;
}

export interface YouTubeUploadIdea {
  title: string;
  hook: string;
  format: string;
  whyItWorks: string;
  outline: string[];
}

export interface YouTubeUploadIdeasResult {
  mode: "live_api" | "sandbox_preview";
  niche: string;
  basedOnMemoryCount: number;
  ideas: YouTubeUploadIdea[];
}

function buildSandboxStats(): YouTubeChannelStatsResult {
  return {
    mode: "sandbox_preview",
    channelId: "UC_SANDBOX_CREATOR_LAB",
    title: "Creator Tech & AI Lab (Preview Telemetry)",
    customUrl: "@creatorlab",
    subscribers: 14820,
    totalViews: 482910,
    videoCount: 46,
    recentUploads: [
      {
        videoId: "demo_vid_1",
        title: "Building a Local Voice Assistant with Gemini Tool Calling",
        publishedAt: new Date(Date.now() - 4 * 86400_000).toISOString(),
      },
      {
        videoId: "demo_vid_2",
        title: "Next.js App Router Latency Tricks Nobody Mentions",
        publishedAt: new Date(Date.now() - 11 * 86400_000).toISOString(),
      },
      {
        videoId: "demo_vid_3",
        title: "TypeScript Agents in Production: Lessons from 30 Days",
        publishedAt: new Date(Date.now() - 19 * 86400_000).toISOString(),
      },
    ],
    note: "Preview data active. Set YOUTUBE_API_KEY and YOUTUBE_CHANNEL_ID (or YOUTUBE_ACCESS_TOKEN) in .env to stream live YouTube Data API v3 stats.",
  };
}

function buildSandboxComments(maxResults: number): YouTubeCommentsResult {
  const sample: YouTubeCommentItem[] = [
    {
      commentId: "demo_c1",
      author: "Elena Vance",
      text: "The audio-reactive core pulse looks insane. Could you do a breakdown on Web Audio AnalyserNode smoothing and wake word detection?",
      likeCount: 42,
      publishedAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
      videoId: "demo_vid_1",
    },
    {
      commentId: "demo_c2",
      author: "Marcus Chen",
      text: "Does the Gemini tool loop keep memory across browser refreshes, or is it backed by a JSON/KV store?",
      likeCount: 19,
      publishedAt: new Date(Date.now() - 9 * 3600_000).toISOString(),
      videoId: "demo_vid_1",
    },
    {
      commentId: "demo_c3",
      author: "DevSprint",
      text: "Would love a follow-up video comparing ElevenLabs latency vs streaming chunked TTS on Vercel edge/serverless.",
      likeCount: 27,
      publishedAt: new Date(Date.now() - 26 * 3600_000).toISOString(),
      videoId: "demo_vid_2",
    },
    {
      commentId: "demo_c4",
      author: "Aria K.",
      text: "Super clean TypeScript architecture. Can you share how you structure function declarations so the model doesn't hallucinate parameters?",
      likeCount: 15,
      publishedAt: new Date(Date.now() - 48 * 3600_000).toISOString(),
      videoId: "demo_vid_3",
    },
    {
      commentId: "demo_c5",
      author: "Samir Patel",
      text: "10/10 editing and pacing. Please make a part 2 integrating Google Calendar automation!",
      likeCount: 11,
      publishedAt: new Date(Date.now() - 72 * 3600_000).toISOString(),
      videoId: "demo_vid_1",
    },
  ];
  return {
    mode: "sandbox_preview",
    channelId: "UC_SANDBOX_CREATOR_LAB",
    comments: sample.slice(0, Math.max(1, Math.min(maxResults, sample.length))),
    note: "Preview comments active. Configure YOUTUBE_API_KEY + YOUTUBE_CHANNEL_ID in .env for live viewer comments.",
  };
}

async function fetchYoutubeJson(url: string, accessToken?: string): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return fetch(url, {
    headers,
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
}

export async function toolYoutubeChannelStats(
  args: Record<string, unknown>
): Promise<YouTubeChannelStatsResult> {
  const cfg = getEnvConfig();
  const requestedChannel =
    typeof args.channelId === "string" && args.channelId.trim()
      ? args.channelId.trim()
      : cfg.youtubeChannelId;

  const canQueryWithToken = Boolean(cfg.youtubeAccessToken);
  const canQueryWithKey = Boolean(cfg.youtubeApiKey && requestedChannel);

  if (!canQueryWithToken && !canQueryWithKey) {
    return buildSandboxStats();
  }

  try {
    const params = new URLSearchParams({
      part: "snippet,statistics,contentDetails",
    });

    if (requestedChannel) {
      if (requestedChannel.startsWith("@")) {
        params.set("forHandle", requestedChannel);
      } else {
        params.set("id", requestedChannel);
      }
    } else if (canQueryWithToken) {
      params.set("mine", "true");
    }

    if (cfg.youtubeApiKey) {
      params.set("key", cfg.youtubeApiKey);
    }

    const res = await fetchYoutubeJson(
      `https://www.googleapis.com/youtube/v3/channels?${params.toString()}`,
      cfg.youtubeAccessToken || undefined
    );

    if (!res.ok) {
      const fb = buildSandboxStats();
      fb.note = `YouTube API returned HTTP ${res.status}; displaying sandbox preview instead.`;
      return fb;
    }

    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        snippet?: { title?: string; customUrl?: string };
        statistics?: {
          subscriberCount?: string;
          viewCount?: string;
          videoCount?: string;
        };
        contentDetails?: {
          relatedPlaylists?: { uploads?: string };
        };
      }>;
    };

    const channel = data.items?.[0];
    if (!channel) {
      const fb = buildSandboxStats();
      fb.note = `Channel '${requestedChannel || "mine"}' not found via YouTube Data API; showing sandbox preview.`;
      return fb;
    }

    const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
    let recentUploads: YouTubeVideoSummary[] = [];

    if (uploadsPlaylistId) {
      const plParams = new URLSearchParams({
        part: "snippet",
        playlistId: uploadsPlaylistId,
        maxResults: "3",
      });
      if (cfg.youtubeApiKey) plParams.set("key", cfg.youtubeApiKey);
      const plRes = await fetchYoutubeJson(
        `https://www.googleapis.com/youtube/v3/playlistItems?${plParams.toString()}`,
        cfg.youtubeAccessToken || undefined
      );
      if (plRes.ok) {
        const plData = (await plRes.json()) as {
          items?: Array<{
            snippet?: {
              title?: string;
              publishedAt?: string;
              resourceId?: { videoId?: string };
            };
          }>;
        };
        recentUploads = (plData.items || []).map((item) => ({
          videoId: item.snippet?.resourceId?.videoId || "",
          title: item.snippet?.title || "Untitled",
          publishedAt: item.snippet?.publishedAt || "",
        }));
      }
    }

    return {
      mode: "live_api",
      channelId: channel.id,
      title: channel.snippet?.title || "YouTube Channel",
      customUrl: channel.snippet?.customUrl,
      subscribers: Number(channel.statistics?.subscriberCount || 0),
      totalViews: Number(channel.statistics?.viewCount || 0),
      videoCount: Number(channel.statistics?.videoCount || 0),
      recentUploads,
    };
  } catch (err) {
    const fb = buildSandboxStats();
    fb.note = `YouTube API request error (${err instanceof Error ? err.message : "unknown"}); showing sandbox preview.`;
    return fb;
  }
}

export async function toolYoutubeLatestComments(
  args: Record<string, unknown>
): Promise<YouTubeCommentsResult> {
  const cfg = getEnvConfig();
  const maxResults =
    typeof args.maxResults === "number" && Number.isFinite(args.maxResults)
      ? Math.max(1, Math.min(15, Math.round(args.maxResults)))
      : 5;
  const requestedChannel =
    typeof args.channelId === "string" && args.channelId.trim()
      ? args.channelId.trim()
      : cfg.youtubeChannelId;

  if (!cfg.youtubeAccessToken && !(cfg.youtubeApiKey && requestedChannel)) {
    return buildSandboxComments(maxResults);
  }

  try {
    let resolvedChannelId = requestedChannel;
    if (!resolvedChannelId || resolvedChannelId.startsWith("@")) {
      const stats = await toolYoutubeChannelStats({ channelId: requestedChannel });
      if (stats.mode === "sandbox_preview") {
        return buildSandboxComments(maxResults);
      }
      resolvedChannelId = stats.channelId;
    }

    const params = new URLSearchParams({
      part: "snippet",
      allThreadsRelatedToChannelId: resolvedChannelId,
      maxResults: String(maxResults),
      order: "time",
      textFormat: "plainText",
    });
    if (cfg.youtubeApiKey) params.set("key", cfg.youtubeApiKey);

    const res = await fetchYoutubeJson(
      `https://www.googleapis.com/youtube/v3/commentThreads?${params.toString()}`,
      cfg.youtubeAccessToken || undefined
    );

    if (!res.ok) {
      const fb = buildSandboxComments(maxResults);
      fb.note = `YouTube commentThreads API returned HTTP ${res.status}; showing sandbox preview.`;
      return fb;
    }

    const data = (await res.json()) as {
      items?: Array<{
        id: string;
        snippet?: {
          videoId?: string;
          topLevelComment?: {
            snippet?: {
              authorDisplayName?: string;
              textDisplay?: string;
              likeCount?: number;
              publishedAt?: string;
            };
          };
        };
      }>;
    };

    const comments: YouTubeCommentItem[] = (data.items || []).map((item) => {
      const top = item.snippet?.topLevelComment?.snippet;
      return {
        commentId: item.id,
        author: top?.authorDisplayName || "Viewer",
        text: top?.textDisplay || "",
        likeCount: top?.likeCount || 0,
        publishedAt: top?.publishedAt || "",
        videoId: item.snippet?.videoId,
      };
    });

    return {
      mode: "live_api",
      channelId: resolvedChannelId,
      comments,
    };
  } catch (err) {
    const fb = buildSandboxComments(maxResults);
    fb.note = `YouTube comments fetch failed (${err instanceof Error ? err.message : "error"}); showing sandbox preview.`;
    return fb;
  }
}

export async function toolYoutubeUploadIdeas(
  args: Record<string, unknown>
): Promise<YouTubeUploadIdeasResult> {
  const count =
    typeof args.count === "number" && Number.isFinite(args.count)
      ? Math.max(1, Math.min(5, Math.round(args.count)))
      : 3;

  const [memories, stats, comments] = await Promise.all([
    listMemories(),
    toolYoutubeChannelStats({}),
    toolYoutubeLatestComments({ maxResults: 4 }),
  ]);

  const memoryTopics = memories
    .filter((m) => m.category === "youtube" || m.category === "work" || m.category === "goal")
    .map((m) => m.fact);

  const rawNiche =
    typeof args.nicheOrTopic === "string" && args.nicheOrTopic.trim()
      ? args.nicheOrTopic.trim()
      : memoryTopics[0] || stats.title || "AI Engineering & Software Systems";

  const topComment = comments.comments[0]?.text || "voice-reactive AI interfaces and tool calling";

  const candidateIdeas: YouTubeUploadIdea[] = [
    {
      title: `I Built a Voice-First AI Command Core in ${rawNiche.slice(0, 36)}`,
      hook: "Open with a 5-second live demo saying 'Hey Ultron' and watching the crimson core execute a real calendar + market lookup.",
      format: "10–12 min Build + Architecture Breakdown",
      whyItWorks: `Directly answers viewer curiosity around "${topComment.slice(0, 75)}" while showcasing live tool execution.`,
      outline: [
        "0:00 — Cold open: live voice trigger + core pulse demo",
        "1:45 — Web Speech API wake-phrase + push-to-talk state machine",
        "4:30 — Gemini multi-turn tool calling & thoughtSignature safety",
        "8:00 — ElevenLabs audio-reactive Web Audio AnalyserNode shader/canvas",
      ],
    },
    {
      title: "Why Most Personal AI Assistants Forget Everything (And How to Fix It)",
      hook: "Compare a stateless chatbot against a memory-injected voice agent that recalls your projects and preferences automatically.",
      format: "8 min Deep Dive + Code Walkthrough",
      whyItWorks:
        memories.length > 0
          ? `Tailored to your stored profile (${memories.length} active memory facts) to show real persistent personalization.`
          : "High search intent around long-term AI memory architectures in TypeScript and Next.js.",
      outline: [
        "0:00 — The stateless amnesia problem",
        "2:10 — Dual-layer memory persistence (JSON/KV + browser fallback)",
        "5:00 — Autonomous save_memory & delete_memory tool declarations",
        "6:45 — Live recall test across fresh conversations",
      ],
    },
    {
      title: "Real-Time Tool Calling: Connecting Calendar, YouTube & Market Telemetry",
      hook: "One spoken sentence triggers three concurrent backend tools in under 2 seconds—here is the exact loop.",
      format: "9 min Practical Tutorial",
      whyItWorks: `Builds directly on your recent upload momentum (${stats.recentUploads[0]?.title || "AI systems"}) with high-utility integrations.`,
      outline: [
        "0:00 — Multi-tool orchestration live stress test",
        "2:30 — Designing strict JSON schemas so Gemini picks the right tool",
        "5:30 — Graceful fallbacks when external API keys or scopes are offline",
        "7:40 — Deploying cleanly to Vercel",
      ],
    },
    {
      title: "Voice UI Design: Making an AI Core Feel Alive at 60 FPS",
      hook: "No spinning loaders—how FFT audio energy drives a reactive crimson command core in real time.",
      format: "7 min Frontend Craft + Visual Breakdown",
      whyItWorks: "Visual engineering videos attract high retention and shareability across developer audiences.",
      outline: [
        "0:00 — Static UI vs audio-reactive command core",
        "2:00 — Connecting AudioBufferSourceNode to AnalyserNode",
        "4:20 — Mapping RMS amplitude to canvas glow, filaments, and shockwaves",
      ],
    },
    {
      title: "Shipping a Full-Stack Voice Agent to Vercel in 15 Minutes",
      hook: "From zero to live HTTPS mic permissions, environment variables, and serverless memory.",
      format: "12 min End-to-End Speedrun",
      whyItWorks: "Strong tutorial search demand for deploying Next.js voice apps with HTTPS microphone access.",
      outline: [
        "0:00 — Why HTTPS matters for Web Speech API in production",
        "3:00 — Securing Gemini & ElevenLabs keys in server route handlers",
        "7:00 — Serverless persistence on Vercel KV vs /tmp",
      ],
    },
  ];

  return {
    mode: stats.mode,
    niche: rawNiche,
    basedOnMemoryCount: memories.length,
    ideas: candidateIdeas.slice(0, count),
  };
}
