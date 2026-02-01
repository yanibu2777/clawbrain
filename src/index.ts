/**
 * ClawBrain - Long-term Memory Plugin for OpenClaw
 *
 * Provides persistent memory that learns and recalls context across sessions.
 * Tools: recall_context, search_memories, save_memory, memory_stats
 */

import { Type } from "@sinclair/typebox";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import { emptyPluginConfigSchema } from "openclaw/plugin-sdk";
import { ClawBrainStorage } from "./storage.js";
import { searchMemories, recallContext } from "./search.js";
import type { MemoryType } from "./types.js";

// Singleton storage instance
let storage: ClawBrainStorage | null = null;

function getStorage(config?: { dataDir?: string }): ClawBrainStorage {
  if (!storage) {
    storage = new ClawBrainStorage(config);
  }
  return storage;
}

const clawbrainPlugin = {
  id: "clawbrain",
  name: "ClawBrain Memory",
  description:
    "Long-term memory layer that learns and recalls your context automatically",
  kind: "extension" as const,
  configSchema: emptyPluginConfigSchema(),

  register(api: OpenClawPluginApi) {
    console.log("[clawbrain] Extension register() called");
    const store = getStorage();

    // ── Tool 1: recall_context ──────────────────────────────────
    api.registerTool(
      {
        name: "recall_context",
        label: "Recall Context",
        description:
          "Retrieve memories relevant to the current conversation context. " +
          "Pass in what you're working on and get back related memories, decisions, and learnings.",
        parameters: Type.Object({
          context: Type.String({
            description:
              "The current context to find relevant memories for (e.g. what you're working on, discussing, or thinking about)",
          }),
          maxResults: Type.Optional(
            Type.Number({
              description: "Maximum number of memories to return (default: 10)",
              default: 10,
              minimum: 1,
              maximum: 50,
            }),
          ),
        }),
        async execute(_toolCallId: string, params: { context: string; maxResults?: number }) {
          try {
            await store.init();
            const allMemories = await store.getAll();
            const results = recallContext(
              params.context,
              allMemories,
              params.maxResults || 10,
            );

            // Touch recalled memories to track access
            if (results.length > 0) {
              await store.touchMany(results.map((r) => r.memory.id));
            }

            const output = {
              memories: results.map((r) => ({
                id: r.memory.id,
                content: r.memory.content,
                type: r.memory.type,
                tags: r.memory.tags,
                relevance: Math.round(r.score * 100) / 100,
                createdAt: r.memory.createdAt,
              })),
              count: results.length,
              totalStored: allMemories.length,
            };

            return {
              content: [
                { type: "text" as const, text: JSON.stringify(output, null, 2) },
              ],
              details: output,
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`[clawbrain] recall_context error: ${msg}`);
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify({ error: msg, memories: [], count: 0 }),
                },
              ],
              details: { error: msg },
            };
          }
        },
      },
      { name: "recall_context" },
    );
    console.log("[clawbrain] recall_context registered");

    // ── Tool 2: search_memories ─────────────────────────────────
    api.registerTool(
      {
        name: "search_memories",
        label: "Search Memories",
        description:
          "Search through stored memories by keyword, type, or tags. " +
          "Use this to find specific things you've remembered.",
        parameters: Type.Object({
          query: Type.String({
            description: "Search query (keywords or phrases)",
          }),
          limit: Type.Optional(
            Type.Number({
              description: "Maximum results to return (default: 20)",
              default: 20,
              minimum: 1,
              maximum: 100,
            }),
          ),
          types: Type.Optional(
            Type.Array(
              Type.Union([
                Type.Literal("preference"),
                Type.Literal("decision"),
                Type.Literal("learning"),
                Type.Literal("context"),
              ]),
              {
                description:
                  'Filter by memory types: "preference", "decision", "learning", "context"',
              },
            ),
          ),
          tags: Type.Optional(
            Type.Array(Type.String(), {
              description: "Filter by tags",
            }),
          ),
        }),
        async execute(
          _toolCallId: string,
          params: {
            query: string;
            limit?: number;
            types?: MemoryType[];
            tags?: string[];
          },
        ) {
          try {
            await store.init();
            const allMemories = await store.getAll();
            const results = searchMemories(params.query, allMemories, {
              limit: params.limit || 20,
              types: params.types,
              tags: params.tags,
            });

            const output = {
              results: results.map((r) => ({
                id: r.memory.id,
                content: r.memory.content,
                type: r.memory.type,
                tags: r.memory.tags,
                score: Math.round(r.score * 100) / 100,
                createdAt: r.memory.createdAt,
                accessCount: r.memory.accessCount,
              })),
              count: results.length,
              query: params.query,
              totalStored: allMemories.length,
            };

            return {
              content: [
                { type: "text" as const, text: JSON.stringify(output, null, 2) },
              ],
              details: output,
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`[clawbrain] search_memories error: ${msg}`);
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify({
                    error: msg,
                    results: [],
                    count: 0,
                    query: params.query,
                  }),
                },
              ],
              details: { error: msg },
            };
          }
        },
      },
      { name: "search_memories" },
    );
    console.log("[clawbrain] search_memories registered");

    // ── Tool 3: save_memory ─────────────────────────────────────
    api.registerTool(
      {
        name: "save_memory",
        label: "Save Memory",
        description:
          "Save an important piece of information to long-term memory. " +
          "Use for preferences, decisions, learnings, or project context worth remembering.",
        parameters: Type.Object({
          content: Type.String({
            description: "The information to remember",
          }),
          type: Type.Union(
            [
              Type.Literal("preference"),
              Type.Literal("decision"),
              Type.Literal("learning"),
              Type.Literal("context"),
            ],
            {
              description:
                'Type of memory: "preference" (user likes/dislikes), "decision" (choices made), "learning" (insights discovered), "context" (project/session info)',
            },
          ),
          tags: Type.Optional(
            Type.Array(Type.String(), {
              description: "Tags for organizing this memory",
            }),
          ),
          metadata: Type.Optional(
            Type.Record(Type.String(), Type.Unknown(), {
              description: "Additional metadata to store",
            }),
          ),
        }),
        async execute(
          _toolCallId: string,
          params: {
            content: string;
            type: MemoryType;
            tags?: string[];
            metadata?: Record<string, unknown>;
          },
        ) {
          try {
            await store.init();
            const memory = await store.save(params.content, params.type, {
              tags: params.tags,
              metadata: params.metadata,
            });

            const output = {
              id: memory.id,
              content: memory.content,
              type: memory.type,
              tags: memory.tags,
              createdAt: memory.createdAt,
              message: "Memory saved successfully",
            };

            return {
              content: [
                { type: "text" as const, text: JSON.stringify(output, null, 2) },
              ],
              details: output,
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`[clawbrain] save_memory error: ${msg}`);
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify({ error: msg }),
                },
              ],
              details: { error: msg },
            };
          }
        },
      },
      { name: "save_memory" },
    );
    console.log("[clawbrain] save_memory registered");

    // ── Tool 4: memory_stats ────────────────────────────────────
    api.registerTool(
      {
        name: "memory_stats",
        label: "Memory Stats",
        description:
          "Get statistics about your stored memories — total count, breakdown by type, top tags, etc.",
        parameters: Type.Object({}),
        async execute(_toolCallId: string) {
          try {
            await store.init();
            const stats = await store.getStats();

            return {
              content: [
                { type: "text" as const, text: JSON.stringify(stats, null, 2) },
              ],
              details: stats,
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error(`[clawbrain] memory_stats error: ${msg}`);
            return {
              content: [
                {
                  type: "text" as const,
                  text: JSON.stringify({ error: msg }),
                },
              ],
              details: { error: msg },
            };
          }
        },
      },
      { name: "memory_stats" },
    );
    console.log("[clawbrain] memory_stats registered");

    console.log("[clawbrain] All 4 tools registered successfully ✓");
  },
};

// Also export storage and search for external use
export { ClawBrainStorage } from "./storage.js";
export { searchMemories, recallContext } from "./search.js";
export type { Memory, MemoryType, MemorySearchResult, ClawBrainStats } from "./types.js";

export default clawbrainPlugin;
