/**
 * ClawBrain Types
 * Core type definitions for the memory framework
 */

export type MemoryType = "preference" | "decision" | "learning" | "context";

export interface Memory {
  /** Unique identifier */
  id: string;
  /** The memory content */
  content: string;
  /** Category of memory */
  type: MemoryType;
  /** Optional tags for organization */
  tags: string[];
  /** Arbitrary metadata */
  metadata: Record<string, unknown>;
  /** ISO timestamp when created */
  createdAt: string;
  /** ISO timestamp when last updated */
  updatedAt: string;
  /** How many times this memory has been accessed/recalled */
  accessCount: number;
  /** Optional source session ID */
  sessionId?: string;
  /** Optional channel where memory was captured */
  channel?: string;
}

export interface MemorySearchResult {
  memory: Memory;
  /** Relevance score (0-1) */
  score: number;
}

export interface SessionSummary {
  id: string;
  sessionId: string;
  summary: string;
  memoryIds: string[];
  createdAt: string;
}

export interface ClawBrainStats {
  totalMemories: number;
  byType: Record<MemoryType, number>;
  totalSessions: number;
  oldestMemory: string | null;
  newestMemory: string | null;
  topTags: Array<{ tag: string; count: number }>;
}

export interface ClawBrainConfig {
  dataDir: string;
  maxResults: number;
  autoCapture: boolean;
}
