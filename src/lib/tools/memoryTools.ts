import { deleteMemory, listMemories, saveMemory } from "../memory";

export async function toolSaveMemory(args: Record<string, unknown>) {
  const fact = typeof args.fact === "string" ? args.fact : "";
  const category = typeof args.category === "string" ? args.category : "general";

  if (!fact.trim()) {
    return { error: "Missing required 'fact' string." };
  }

  const res = await saveMemory(fact, category);
  return {
    status: res.action,
    memory: res.memory,
    totalFacts: res.total,
  };
}

export async function toolListMemories() {
  const memories = await listMemories();
  return {
    count: memories.length,
    memories,
  };
}

export async function toolDeleteMemory(args: Record<string, unknown>) {
  const idOrQuery =
    typeof args.idOrQuery === "string"
      ? args.idOrQuery
      : typeof args.id === "string"
        ? args.id
        : typeof args.query === "string"
          ? args.query
          : "";

  if (!idOrQuery.trim()) {
    return { error: "Missing 'idOrQuery' parameter to identify the memory to remove." };
  }

  const res = await deleteMemory(idOrQuery);
  return {
    deleted: res.deleted,
    found: Boolean(res.deleted),
    totalFacts: res.total,
  };
}
