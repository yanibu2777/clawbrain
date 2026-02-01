/**
 * ClawBrain Tests
 * Tests for storage engine and search functionality
 * Run with: node --test tests/clawbrain.test.mjs
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

// We test the core logic directly (not the OpenClaw plugin wrapper)
// Import source modules - since these are .ts files, we test the logic via inline implementations

// ── Inline implementations for testing (mirrors src/) ────────────────

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
  "of", "with", "by", "from", "is", "it", "as", "be", "was", "are",
  "been", "being", "have", "has", "had", "do", "does", "did", "will",
  "would", "could", "should", "may", "might", "can", "shall", "this",
  "that", "these", "those", "i", "you", "he", "she", "we", "they",
  "me", "him", "her", "us", "them", "my", "your", "his", "its", "our",
  "their", "what", "which", "who", "whom", "when", "where", "why", "how",
  "all", "each", "every", "both", "few", "more", "most", "other", "some",
  "such", "no", "not", "only", "own", "same", "so", "than", "too",
  "very", "just", "about", "above", "after", "again", "also", "am",
  "any", "because", "before", "between", "during", "here", "if", "into",
  "no", "nor", "now", "off", "once", "out", "over", "re", "then",
  "there", "through", "under", "until", "up", "while",
]);

function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[^\w\s'-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

function termFrequency(tokens) {
  const freq = new Map();
  const total = tokens.length || 1;
  for (const token of tokens) {
    freq.set(token, (freq.get(token) || 0) + 1);
  }
  for (const [term, count] of freq) {
    freq.set(term, count / total);
  }
  return freq;
}

function inverseDocFrequency(term, documents) {
  const docsWithTerm = documents.filter((doc) => doc.includes(term)).length;
  if (docsWithTerm === 0) return 0;
  return Math.log((documents.length + 1) / (docsWithTerm + 1)) + 1;
}

function tfidfScore(queryTokens, docTokens, allDocTokens) {
  if (queryTokens.length === 0 || docTokens.length === 0) return 0;
  const docTf = termFrequency(docTokens);
  let score = 0;
  for (const term of queryTokens) {
    const tf = docTf.get(term) || 0;
    const idf = inverseDocFrequency(term, allDocTokens);
    score += tf * idf;
  }
  return score / queryTokens.length;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function bigramBonus(query, content) {
  const qLower = query.toLowerCase();
  const cLower = content.toLowerCase();
  const qWords = qLower.split(/\s+/).filter((w) => w.length > 1);
  if (qWords.length < 2) return 0;
  let matches = 0;
  for (let i = 0; i < qWords.length - 1; i++) {
    const bigram = qWords[i] + " " + qWords[i + 1];
    if (cLower.includes(bigram)) matches++;
  }
  return (matches / (qWords.length - 1)) * 0.3;
}

function searchMemories(query, memories, options = {}) {
  const opts = {
    limit: 10,
    types: [],
    tags: [],
    minScore: 0.01,
    recencyBoost: true,
    popularityBoost: true,
    ...options,
  };

  if (!query.trim() || memories.length === 0) return [];

  let filtered = memories;
  if (opts.types && opts.types.length > 0) {
    filtered = filtered.filter((m) => opts.types.includes(m.type));
  }
  if (opts.tags && opts.tags.length > 0) {
    const tagSet = new Set(opts.tags.map((t) => t.toLowerCase()));
    filtered = filtered.filter((m) =>
      m.tags.some((t) => tagSet.has(t.toLowerCase()))
    );
  }
  if (filtered.length === 0) return [];

  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) return [];

  const docTokensList = filtered.map((m) =>
    tokenize(m.content + " " + m.tags.join(" "))
  );

  const results = [];
  const now = Date.now();

  for (let i = 0; i < filtered.length; i++) {
    const memory = filtered[i];
    const docTokens = docTokensList[i];

    let score = tfidfScore(queryTokens, docTokens, docTokensList);
    score += bigramBonus(query, memory.content);

    if (memory.content.toLowerCase().includes(query.toLowerCase())) {
      score += 0.2;
    }

    if (opts.recencyBoost) {
      const ageMs = now - new Date(memory.createdAt).getTime();
      const ageDays = ageMs / (1000 * 60 * 60 * 24);
      const recency = Math.max(0, 1 - ageDays / 30) * 0.15;
      score += recency;
    }

    if (opts.popularityBoost && memory.accessCount > 0) {
      const popularity = Math.min(memory.accessCount / 20, 1) * 0.1;
      score += popularity;
    }

    score = clamp(score, 0, 1);

    if (score >= opts.minScore) {
      results.push({ memory, score });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, opts.limit);
}

// ── Storage tests using JSON files ──────────────────────────────────

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { randomUUID } from "node:crypto";

class TestStorage {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.memoriesPath = join(dataDir, "memories.json");
    this.memories = new Map();
  }

  async init() {
    await mkdir(this.dataDir, { recursive: true });
    if (existsSync(this.memoriesPath)) {
      const raw = await readFile(this.memoriesPath, "utf-8");
      const data = JSON.parse(raw);
      for (const mem of data) this.memories.set(mem.id, mem);
    }
  }

  async save(content, type, options = {}) {
    const now = new Date().toISOString();
    const memory = {
      id: `mem_${Date.now()}_${randomUUID().slice(0, 8)}`,
      content,
      type,
      tags: options.tags || [],
      metadata: options.metadata || {},
      createdAt: now,
      updatedAt: now,
      accessCount: 0,
    };
    this.memories.set(memory.id, memory);
    await this.persist();
    return memory;
  }

  async getAll() {
    return Array.from(this.memories.values());
  }

  async get(id) {
    return this.memories.get(id) || null;
  }

  async delete(id) {
    if (!this.memories.has(id)) return false;
    this.memories.delete(id);
    await this.persist();
    return true;
  }

  async persist() {
    const data = Array.from(this.memories.values());
    await writeFile(this.memoriesPath, JSON.stringify(data, null, 2), "utf-8");
  }
}

// ── Test Suite ───────────────────────────────────────────────────────

describe("ClawBrain Utilities", () => {
  it("tokenize: removes stop words and punctuation", () => {
    const tokens = tokenize("The quick brown fox jumps over the lazy dog!");
    assert.ok(!tokens.includes("the"));
    assert.ok(tokens.includes("quick"));
    assert.ok(tokens.includes("brown"));
    assert.ok(tokens.includes("fox"));
    assert.ok(tokens.includes("jumps"));
    assert.ok(tokens.includes("lazy"));
    assert.ok(tokens.includes("dog"));
  });

  it("tokenize: handles empty and whitespace", () => {
    assert.deepEqual(tokenize(""), []);
    assert.deepEqual(tokenize("   "), []);
    assert.deepEqual(tokenize("a the is"), []);
  });

  it("tokenize: lowercases everything", () => {
    const tokens = tokenize("OAuth2 Authentication PKCE");
    assert.ok(tokens.includes("oauth2"));
    assert.ok(tokens.includes("authentication"));
    assert.ok(tokens.includes("pkce"));
  });

  it("termFrequency: calculates normalized frequencies", () => {
    const tf = termFrequency(["hello", "world", "hello"]);
    assert.equal(tf.get("hello"), 2 / 3);
    assert.equal(tf.get("world"), 1 / 3);
  });

  it("tfidfScore: returns 0 for empty inputs", () => {
    assert.equal(tfidfScore([], ["hello"], [["hello"]]), 0);
    assert.equal(tfidfScore(["hello"], [], [[]]), 0);
  });

  it("tfidfScore: scores relevant documents higher", () => {
    const query = tokenize("authentication oauth");
    const doc1 = tokenize("OAuth2 authentication with PKCE flow for secure login");
    const doc2 = tokenize("Database schema migration for user profiles");
    const doc3 = tokenize("CSS styling for the landing page header");

    const allDocs = [doc1, doc2, doc3];

    const score1 = tfidfScore(query, doc1, allDocs);
    const score2 = tfidfScore(query, doc2, allDocs);
    const score3 = tfidfScore(query, doc3, allDocs);

    assert.ok(score1 > score2, `Expected ${score1} > ${score2}`);
    assert.ok(score1 > score3, `Expected ${score1} > ${score3}`);
  });

  it("bigramBonus: returns bonus for phrase matches", () => {
    const bonus = bigramBonus(
      "database migration",
      "We ran a database migration to update the schema"
    );
    assert.ok(bonus > 0, `Expected bonus > 0, got ${bonus}`);
  });

  it("bigramBonus: returns 0 for single words", () => {
    assert.equal(bigramBonus("hello", "hello world"), 0);
  });
});

describe("ClawBrain Search", () => {
  const memories = [
    {
      id: "1",
      content: "User prefers dark mode in all applications",
      type: "preference",
      tags: ["ui", "theme"],
      metadata: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      accessCount: 5,
    },
    {
      id: "2",
      content: "Decided to use PostgreSQL instead of MySQL for the main database",
      type: "decision",
      tags: ["database", "architecture"],
      metadata: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      accessCount: 3,
    },
    {
      id: "3",
      content: "Learned that bcrypt with cost factor 12 is optimal for password hashing",
      type: "learning",
      tags: ["security", "authentication"],
      metadata: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      accessCount: 1,
    },
    {
      id: "4",
      content: "The project uses Next.js 14 with App Router and TypeScript",
      type: "context",
      tags: ["tech-stack", "frontend"],
      metadata: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      accessCount: 10,
    },
    {
      id: "5",
      content: "OAuth2 with PKCE flow is used for authentication, JWT tokens expire after 1 hour",
      type: "decision",
      tags: ["security", "authentication", "architecture"],
      metadata: {},
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      accessCount: 7,
    },
  ];

  it("search: finds relevant memories", () => {
    const results = searchMemories("database", memories);
    assert.ok(results.length > 0, "Expected at least one result");
    assert.ok(
      results[0].memory.content.toLowerCase().includes("database") ||
        results[0].memory.content.toLowerCase().includes("postgresql"),
      "Top result should be about databases"
    );
  });

  it("search: returns empty for no match", () => {
    const results = searchMemories("quantum physics rocket science", memories);
    // Might find weak matches, but should be few
    for (const r of results) {
      assert.ok(r.score < 0.5, "Non-matching results should have low scores");
    }
  });

  it("search: filters by type", () => {
    const results = searchMemories("authentication", memories, {
      types: ["decision"],
    });
    for (const r of results) {
      assert.equal(r.memory.type, "decision");
    }
  });

  it("search: filters by tags", () => {
    const results = searchMemories("security", memories, {
      tags: ["authentication"],
    });
    for (const r of results) {
      assert.ok(
        r.memory.tags.some((t) => t.toLowerCase() === "authentication"),
        "All results should have authentication tag"
      );
    }
  });

  it("search: respects limit", () => {
    const results = searchMemories("the", memories, { limit: 2, minScore: 0 });
    assert.ok(results.length <= 2);
  });

  it("search: empty query returns empty", () => {
    const results = searchMemories("", memories);
    assert.deepEqual(results, []);
  });

  it("search: empty memories returns empty", () => {
    const results = searchMemories("test", []);
    assert.deepEqual(results, []);
  });

  it("search: authentication query finds auth-related memories", () => {
    const results = searchMemories("authentication security", memories);
    assert.ok(results.length >= 2, "Should find multiple auth-related memories");
    // OAuth and bcrypt memories should be top results
    const ids = results.slice(0, 3).map((r) => r.memory.id);
    assert.ok(
      ids.includes("5") || ids.includes("3"),
      "Auth memories should rank high"
    );
  });
});

describe("ClawBrain Storage", () => {
  let tmpDir;
  let store;

  before(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), "clawbrain-test-"));
    store = new TestStorage(tmpDir);
    await store.init();
  });

  after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("save: creates a memory with all fields", async () => {
    const mem = await store.save("Test preference", "preference", {
      tags: ["test"],
      metadata: { source: "unit-test" },
    });

    assert.ok(mem.id.startsWith("mem_"));
    assert.equal(mem.content, "Test preference");
    assert.equal(mem.type, "preference");
    assert.deepEqual(mem.tags, ["test"]);
    assert.equal(mem.accessCount, 0);
    assert.ok(mem.createdAt);
  });

  it("save: persists to disk", async () => {
    await store.save("Persistent memory", "learning");

    // Create new store instance and load
    const store2 = new TestStorage(tmpDir);
    await store2.init();
    const all = await store2.getAll();

    assert.ok(all.length >= 2, "Should have at least 2 memories after reload");
    assert.ok(
      all.some((m) => m.content === "Persistent memory"),
      "Should find persisted memory"
    );
  });

  it("get: retrieves by ID", async () => {
    const saved = await store.save("Get test", "context");
    const retrieved = await store.get(saved.id);

    assert.ok(retrieved);
    assert.equal(retrieved.content, "Get test");
    assert.equal(retrieved.id, saved.id);
  });

  it("get: returns null for missing ID", async () => {
    const result = await store.get("nonexistent_id");
    assert.equal(result, null);
  });

  it("delete: removes a memory", async () => {
    const saved = await store.save("Delete me", "context");
    const deleted = await store.delete(saved.id);

    assert.equal(deleted, true);
    const retrieved = await store.get(saved.id);
    assert.equal(retrieved, null);
  });

  it("delete: returns false for missing ID", async () => {
    const result = await store.delete("nonexistent_id");
    assert.equal(result, false);
  });

  it("getAll: returns all memories", async () => {
    // Save a few more
    await store.save("Memory A", "preference");
    await store.save("Memory B", "decision");

    const all = await store.getAll();
    assert.ok(all.length >= 2);
  });

  it("save: handles special characters", async () => {
    const content = 'Use "prepared statements" for SQL — it\'s safer! 🔒';
    const mem = await store.save(content, "learning", {
      tags: ["sql", "security"],
    });

    const retrieved = await store.get(mem.id);
    assert.equal(retrieved.content, content);
  });

  it("save: handles large content", async () => {
    const content = "x".repeat(10000);
    const mem = await store.save(content, "context");
    assert.equal(mem.content.length, 10000);
  });
});

describe("Integration: Storage + Search", () => {
  let tmpDir;
  let store;

  before(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), "clawbrain-integration-"));
    store = new TestStorage(tmpDir);
    await store.init();

    // Seed with test data
    await store.save("User prefers TypeScript over JavaScript", "preference", {
      tags: ["language", "typescript"],
    });
    await store.save("Decided to use Tailwind CSS for styling", "decision", {
      tags: ["css", "frontend"],
    });
    await store.save(
      "Redis pub/sub is great for real-time features",
      "learning",
      { tags: ["redis", "backend"] }
    );
    await store.save("Project uses monorepo with Turborepo", "context", {
      tags: ["architecture", "tooling"],
    });
    await store.save(
      "Always validate input on both client and server side",
      "learning",
      { tags: ["security", "validation"] }
    );
  });

  after(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("search persisted memories", async () => {
    const all = await store.getAll();
    const results = searchMemories("typescript language", all);
    assert.ok(results.length > 0);
    assert.ok(
      results[0].memory.content.includes("TypeScript"),
      "Should find TypeScript memory"
    );
  });

  it("filter by type after storage", async () => {
    const all = await store.getAll();
    const results = searchMemories("frontend styling", all, {
      types: ["decision"],
    });
    for (const r of results) {
      assert.equal(r.memory.type, "decision");
    }
  });

  it("search with tags filter", async () => {
    const all = await store.getAll();
    const results = searchMemories("backend", all, {
      tags: ["redis"],
    });
    assert.ok(results.length > 0);
    assert.ok(results[0].memory.tags.includes("redis"));
  });
});

console.log("\n🧠 ClawBrain test suite running...\n");
