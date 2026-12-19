import { promises as fs } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { getEnvConfig } from "./env";

export type MemoryCategory =
  | "identity"
  | "preference"
  | "work"
  | "schedule"
  | "goal"
  | "youtube"
  | "general";

export interface MemoryFact {
  id: string;
  fact: string;
  category: MemoryCategory;
  createdAt: string;
  updatedAt: string;
}

const VALID_CATEGORIES = new Set<MemoryCategory>([
  "identity",
  "preference",
  "work",
  "schedule",
  "goal",
  "youtube",
  "general",
]);

const KV_MEMORY_KEY = "ultron:memories:v1";
const TMP_MEMORY_PATH = "/tmp/ultron-memory.json";

function normalizeCategory(input?: string): MemoryCategory {
  const lower = (input || "general").toLowerCase().trim() as MemoryCategory;
  return VALID_CATEGORIES.has(lower) ? lower : "general";
}

function getPrimaryMemoryPath(): string {
  if (process.env.MEMORY_FILE_PATH) {
    return process.env.MEMORY_FILE_PATH;
  }
  if (process.env.VERCEL) {
    return TMP_MEMORY_PATH;
  }
  return path.join(process.cwd(), "data", "memory.json");
}

function sanitizeFacts(raw: unknown): MemoryFact[] {
  if (!Array.isArray(raw)) return [];
  const results: MemoryFact[] = [];
  for (const item of raw) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as MemoryFact).fact === "string" &&
      (item as MemoryFact).fact.trim().length > 0
    ) {
      const m = item as Partial<MemoryFact>;
      const now = new Date().toISOString();
      results.push({
        id: typeof m.id === "string" && m.id.trim() ? m.id : crypto.randomUUID(),
        fact: m.fact!.trim(),
        category: normalizeCategory(m.category),
        createdAt: typeof m.createdAt === "string" ? m.createdAt : now,
        updatedAt: typeof m.updatedAt === "string" ? m.updatedAt : now,
      });
    }
  }
  return results;
}

async function readFromKV(): Promise<MemoryFact[] | null> {
  const { kvRestApiUrl, kvRestApiToken } = getEnvConfig();
  if (!kvRestApiUrl || !kvRestApiToken) return null;

  try {
    const res = await fetch(kvRestApiUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${kvRestApiToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(["GET", KV_MEMORY_KEY]),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { result?: string | null };
    if (!data.result) return [];
    return sanitizeFacts(JSON.parse(data.result));
  } catch {
    return [];
  }
}

async function writeToKV(facts: MemoryFact[]): Promise<boolean> {
  const { kvRestApiUrl, kvRestApiToken } = getEnvConfig();
  if (!kvRestApiUrl || !kvRestApiToken) return false;

  const res = await fetch(kvRestApiUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${kvRestApiToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["SET", KV_MEMORY_KEY, JSON.stringify(facts)]),
    cache: "no-store",
  });
  return res.ok;
}

async function readFromFile(): Promise<MemoryFact[]> {
  const candidates = Array.from(new Set([getPrimaryMemoryPath(), TMP_MEMORY_PATH]));
  for (const filePath of candidates) {
    try {
      const raw = await fs.readFile(filePath, "utf-8");
      const parsed = JSON.parse(raw);
      return sanitizeFacts(parsed);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") {
        continue;
      }
    }
  }
  return [];
}

let memoryMutex: Promise<void> = Promise.resolve();

function withMemoryLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = memoryMutex.then(fn, fn);
  memoryMutex = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function atomicWriteFile(filePath: string, payload: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random()
    .toString(36)
    .slice(2, 7)}.tmp`;
  await fs.writeFile(tmpPath, payload, "utf-8");
  await fs.rename(tmpPath, filePath);
}

async function writeToFile(facts: MemoryFact[]): Promise<void> {
  const primary = getPrimaryMemoryPath();
  const payload = JSON.stringify(facts, null, 2) + "\n";

  try {
    await atomicWriteFile(primary, payload);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (
      primary !== TMP_MEMORY_PATH &&
      (code === "EROFS" || code === "EACCES" || code === "EPERM")
    ) {
      await atomicWriteFile(TMP_MEMORY_PATH, payload);
    } else {
      throw err;
    }
  }
}

async function writeAllMemories(facts: MemoryFact[]): Promise<void> {
  const { kvRestApiUrl, kvRestApiToken } = getEnvConfig();
  if (kvRestApiUrl && kvRestApiToken) {
    const ok = await writeToKV(facts);
    if (ok) return;
  }
  await writeToFile(facts);
}

async function readMemoriesUnlocked(seedMemories?: MemoryFact[]): Promise<MemoryFact[]> {
  const kvFacts = await readFromKV();
  let facts = kvFacts !== null ? kvFacts : await readFromFile();

  if (facts.length === 0 && Array.isArray(seedMemories) && seedMemories.length > 0) {
    const sanitized = sanitizeFacts(seedMemories);
    if (sanitized.length > 0) {
      facts = sanitized;
      await writeAllMemories(facts).catch(() => {});
    }
  }

  return facts;
}

export function listMemories(seedMemories?: MemoryFact[]): Promise<MemoryFact[]> {
  return withMemoryLock(() => readMemoriesUnlocked(seedMemories));
}

export function saveMemory(
  factInput: string,
  categoryInput?: string
): Promise<{ memory: MemoryFact; action: "created" | "updated"; total: number }> {
  return withMemoryLock(async () => {
    const cleanFact = factInput.replace(/\s+/g, " ").trim();
    if (!cleanFact) {
      throw new Error("Memory fact cannot be empty.");
    }

    const category = normalizeCategory(categoryInput);
    const existing = await readMemoriesUnlocked();
    const normalizedTarget = cleanFact.toLowerCase();

    const idx = existing.findIndex(
      (m) => m.fact.toLowerCase() === normalizedTarget
    );

    const now = new Date().toISOString();
    if (idx >= 0) {
      const updated: MemoryFact = {
        ...existing[idx],
        fact: cleanFact,
        category: categoryInput ? category : existing[idx].category,
        updatedAt: now,
      };
      const next = [...existing];
      next[idx] = updated;
      await writeAllMemories(next);
      return { memory: updated, action: "updated", total: next.length };
    }

    const created: MemoryFact = {
      id: crypto.randomUUID(),
      fact: cleanFact,
      category,
      createdAt: now,
      updatedAt: now,
    };
    const next = [created, ...existing];
    await writeAllMemories(next);
    return { memory: created, action: "created", total: next.length };
  });
}

export function deleteMemory(
  idOrQuery: string
): Promise<{ deleted: MemoryFact | null; total: number }> {
  return withMemoryLock(async () => {
    const q = idOrQuery.trim();
    const existing = await readMemoriesUnlocked();
    if (!q) {
      return { deleted: null, total: existing.length };
    }

    let idx = existing.findIndex((m) => m.id === q);
    if (idx < 0) {
      const lower = q.toLowerCase();
      idx = existing.findIndex((m) => m.fact.toLowerCase() === lower);
    }
    if (idx < 0) {
      const lower = q.toLowerCase();
      idx = existing.findIndex((m) => m.fact.toLowerCase().includes(lower));
    }

    if (idx < 0) {
      return { deleted: null, total: existing.length };
    }

    const deleted = existing[idx];
    const next = existing.filter((_, i) => i !== idx);
    await writeAllMemories(next);
    return { deleted, total: next.length };
  });
}

export function formatMemoriesForPrompt(memories: MemoryFact[]): string {
  if (!memories || memories.length === 0) {
    return "No personal facts stored yet.";
  }
  return memories
    .map((m) => `- (${m.category}) [id:${m.id.slice(0, 8)}] ${m.fact}`)
    .join("\n");
}
