/**
 * ClawBrain Storage Engine
 * JSON file-based persistent memory storage with atomic writes
 */

import { readFile, writeFile, mkdir, rename, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import type {
  Memory,
  MemoryType,
  SessionSummary,
  ClawBrainStats,
  ClawBrainConfig,
} from "./types.js";
import { generateId, nowISO } from "./utils.js";

const DEFAULT_DATA_DIR = join(homedir(), ".clawbrain");
const MEMORIES_FILE = "memories.json";
const SESSIONS_DIR = "sessions";

export class ClawBrainStorage {
  private dataDir: string;
  private memoriesPath: string;
  private sessionsDir: string;
  private memories: Map<string, Memory> = new Map();
  private loaded = false;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(config?: Partial<ClawBrainConfig>) {
    this.dataDir = config?.dataDir || DEFAULT_DATA_DIR;
    this.memoriesPath = join(this.dataDir, MEMORIES_FILE);
    this.sessionsDir = join(this.dataDir, SESSIONS_DIR);
  }

  /**
   * Initialize storage - create directories and load existing data
   */
  async init(): Promise<void> {
    if (this.loaded) return;

    // Ensure directories exist
    await mkdir(this.dataDir, { recursive: true });
    await mkdir(this.sessionsDir, { recursive: true });

    // Load existing memories
    await this.load();
    this.loaded = true;
  }

  /**
   * Load memories from disk
   */
  private async load(): Promise<void> {
    try {
      if (existsSync(this.memoriesPath)) {
        const raw = await readFile(this.memoriesPath, "utf-8");
        const data: Memory[] = JSON.parse(raw);
        this.memories.clear();
        for (const mem of data) {
          this.memories.set(mem.id, mem);
        }
      }
    } catch (err) {
      // If file is corrupted, start fresh but backup the bad file
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[clawbrain] Failed to load memories: ${msg}`);
      if (existsSync(this.memoriesPath)) {
        const backup = this.memoriesPath + `.backup.${Date.now()}`;
        try {
          await rename(this.memoriesPath, backup);
          console.error(`[clawbrain] Corrupted file backed up to ${backup}`);
        } catch {
          // Best effort
        }
      }
    }
  }

  /**
   * Persist memories to disk (atomic write via temp file)
   */
  private async persist(): Promise<void> {
    // Queue writes to prevent concurrent file access
    this.writeQueue = this.writeQueue.then(async () => {
      const data = Array.from(this.memories.values());
      const json = JSON.stringify(data, null, 2);
      const tmpPath = this.memoriesPath + `.tmp.${randomUUID().slice(0, 8)}`;

      try {
        await mkdir(dirname(this.memoriesPath), { recursive: true });
        await writeFile(tmpPath, json, "utf-8");
        await rename(tmpPath, this.memoriesPath);
      } catch (err) {
        // Clean up temp file on failure
        try {
          const { unlink } = await import("node:fs/promises");
          await unlink(tmpPath);
        } catch {
          // Best effort
        }
        throw err;
      }
    });

    return this.writeQueue;
  }

  /**
   * Save a new memory
   */
  async save(
    content: string,
    type: MemoryType,
    options: {
      tags?: string[];
      metadata?: Record<string, unknown>;
      sessionId?: string;
      channel?: string;
    } = {},
  ): Promise<Memory> {
    await this.init();

    const now = nowISO();
    const memory: Memory = {
      id: generateId(),
      content,
      type,
      tags: options.tags || [],
      metadata: options.metadata || {},
      createdAt: now,
      updatedAt: now,
      accessCount: 0,
      sessionId: options.sessionId,
      channel: options.channel,
    };

    this.memories.set(memory.id, memory);
    await this.persist();

    return memory;
  }

  /**
   * Update an existing memory
   */
  async update(
    id: string,
    updates: Partial<Pick<Memory, "content" | "type" | "tags" | "metadata">>,
  ): Promise<Memory | null> {
    await this.init();

    const existing = this.memories.get(id);
    if (!existing) return null;

    const updated: Memory = {
      ...existing,
      ...updates,
      updatedAt: nowISO(),
    };

    this.memories.set(id, updated);
    await this.persist();

    return updated;
  }

  /**
   * Delete a memory
   */
  async delete(id: string): Promise<boolean> {
    await this.init();

    if (!this.memories.has(id)) return false;

    this.memories.delete(id);
    await this.persist();

    return true;
  }

  /**
   * Get a memory by ID
   */
  async get(id: string): Promise<Memory | null> {
    await this.init();
    return this.memories.get(id) || null;
  }

  /**
   * Get all memories (for search operations)
   */
  async getAll(): Promise<Memory[]> {
    await this.init();
    return Array.from(this.memories.values());
  }

  /**
   * Increment access count for a memory (called on recall)
   */
  async touch(id: string): Promise<void> {
    await this.init();
    const mem = this.memories.get(id);
    if (mem) {
      mem.accessCount++;
      mem.updatedAt = nowISO();
      // Don't persist on every touch - batch it
    }
  }

  /**
   * Batch touch multiple memories and persist
   */
  async touchMany(ids: string[]): Promise<void> {
    await this.init();
    for (const id of ids) {
      const mem = this.memories.get(id);
      if (mem) {
        mem.accessCount++;
        mem.updatedAt = nowISO();
      }
    }
    await this.persist();
  }

  /**
   * Save a session summary
   */
  async saveSessionSummary(
    sessionId: string,
    summary: string,
    memoryIds: string[],
  ): Promise<SessionSummary> {
    await this.init();

    const entry: SessionSummary = {
      id: `sess_${Date.now()}_${randomUUID().slice(0, 8)}`,
      sessionId,
      summary,
      memoryIds,
      createdAt: nowISO(),
    };

    const filePath = join(this.sessionsDir, `${entry.id}.json`);
    await writeFile(filePath, JSON.stringify(entry, null, 2), "utf-8");

    return entry;
  }

  /**
   * Get statistics about stored memories
   */
  async getStats(): Promise<ClawBrainStats> {
    await this.init();

    const all = Array.from(this.memories.values());
    const byType: Record<MemoryType, number> = {
      preference: 0,
      decision: 0,
      learning: 0,
      context: 0,
    };

    const tagCounts = new Map<string, number>();
    let oldest: string | null = null;
    let newest: string | null = null;

    for (const mem of all) {
      byType[mem.type]++;

      for (const tag of mem.tags) {
        tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
      }

      if (!oldest || mem.createdAt < oldest) oldest = mem.createdAt;
      if (!newest || mem.createdAt > newest) newest = mem.createdAt;
    }

    // Count session files
    let totalSessions = 0;
    try {
      const sessionFiles = await readdir(this.sessionsDir);
      totalSessions = sessionFiles.filter((f) => f.endsWith(".json")).length;
    } catch {
      // Directory might not exist yet
    }

    const topTags = Array.from(tagCounts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    return {
      totalMemories: all.length,
      byType,
      totalSessions,
      oldestMemory: oldest,
      newestMemory: newest,
      topTags,
    };
  }

  /**
   * Prune old memories beyond a day threshold
   */
  async prune(olderThanDays: number): Promise<number> {
    await this.init();

    const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
    let pruned = 0;

    for (const [id, mem] of this.memories) {
      if (new Date(mem.createdAt).getTime() < cutoff) {
        this.memories.delete(id);
        pruned++;
      }
    }

    if (pruned > 0) await this.persist();
    return pruned;
  }

  /**
   * Export all memories as JSON
   */
  async exportAll(): Promise<string> {
    await this.init();
    return JSON.stringify(Array.from(this.memories.values()), null, 2);
  }

  /**
   * Import memories from JSON (merges, doesn't overwrite)
   */
  async importMemories(json: string): Promise<number> {
    await this.init();

    const data: Memory[] = JSON.parse(json);
    let imported = 0;

    for (const mem of data) {
      if (!this.memories.has(mem.id)) {
        this.memories.set(mem.id, mem);
        imported++;
      }
    }

    if (imported > 0) await this.persist();
    return imported;
  }
}
