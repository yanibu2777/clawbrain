# 🧠 ClawBrain

**Long-term memory layer for [OpenClaw](https://github.com/openclaw/openclaw) that learns and recalls your project context automatically.**

No external databases. No complex setup. Just plug in and your AI assistant remembers everything.

```
┌─────────────────────────────────────────────────────────────┐
│                                                             │
│  Session #1: "Set up auth with OAuth"                       │
│       → ClawBrain captures: OAuth2, PKCE, JWT, bcrypt       │
│                                                             │
│  Session #47: "Add password reset flow"                     │
│       → ClawBrain recalls: Your auth setup, token config,   │
│         security decisions — automatically                  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

[Install](#-quick-install) •
[Features](#-features) •
[How It Works](#-how-it-works) •
[Tools](#-tools) •
[Config](#%EF%B8%8F-configuration) •
[API](#-api-exports)

---

## ⚡ Quick Install

### As OpenClaw Extension (Recommended)

```bash
# Clone into OpenClaw's extensions directory
cd ~/.openclaw/extensions
git clone https://github.com/yanibu2777/clawbrain.git clawbrain
cd clawbrain
npm install

# Enable the plugin
openclaw plugins enable clawbrain

# Restart the gateway
openclaw gateway restart
```

### Via npm

```bash
openclaw plugins install @yanibu2777/clawbrain
```

That's it. ClawBrain starts working automatically.

---

## ✨ Features

| Feature | Description |
|---------|-------------|
| **🔍 Smart Recall** | TF-IDF relevance search finds the right memories for your current context |
| **💾 Persistent Storage** | JSON file storage — no database required, human-readable, easy to backup |
| **🏷️ Type System** | Organize memories as preferences, decisions, learnings, or context |
| **🔖 Tags** | Tag memories for precise filtering and organization |
| **📊 Statistics** | Track your memory usage, types, and access patterns |
| **⚡ Zero Dependencies** | No ChromaDB, no SQLite, no external services — just Node.js |
| **🔒 Atomic Writes** | Write-ahead temp files prevent data corruption |
| **📈 Access Tracking** | Frequently recalled memories get boosted in search results |
| **🕐 Recency Boost** | Newer memories are weighted slightly higher |
| **🔤 Phrase Matching** | Bigram analysis catches multi-word concepts |

---

## 🔧 How It Works

```
╔════════════════════════════════════╗
║      OPENCLAW AGENT SESSION        ║
╚════════════════╤═══════════════════╝
                 │
    ┌────────────┼────────────┐
    │            │            │
    ▼            ▼            ▼
┌────────┐  ┌────────┐  ┌────────┐
│ recall │  │ search │  │  save  │
│context │  │memories│  │ memory │
└───┬────┘  └───┬────┘  └───┬────┘
    │           │            │
    └────────────┼────────────┘
                 │
    ╔════════════╧════════════╗
    ║    CLAWBRAIN ENGINE     ║
    ╠═════════════════════════╣
    ║  TF-IDF Search Engine   ║
    ║  + Recency Boost        ║
    ║  + Popularity Boost     ║
    ║  + Phrase Matching      ║
    ╚════════════╤════════════╝
                 │
    ╔════════════╧════════════╗
    ║   ~/.clawbrain/         ║
    ║   ├── memories.json     ║
    ║   └── sessions/         ║
    ╚═════════════════════════╝
```

1. **Save**: When you or your agent discovers something worth remembering, `save_memory` stores it with type, tags, and metadata
2. **Recall**: At the start of work, `recall_context` finds memories relevant to what you're doing
3. **Search**: Need something specific? `search_memories` lets you query by keywords, type, or tags
4. **Stats**: `memory_stats` gives you a bird's-eye view of your stored knowledge

---

## 🛠️ Tools

### `recall_context`

Find memories relevant to your current work context.

```
recall_context({
  context: "Setting up authentication for the new API",
  maxResults: 5
})
```

**Returns** memories scored by relevance, with recency and access frequency boosts.

### `search_memories`

Search by keyword, type, or tags.

```
search_memories({
  query: "database schema",
  limit: 10,
  types: ["decision", "learning"],
  tags: ["architecture"]
})
```

### `save_memory`

Store important information for future recall.

```
save_memory({
  content: "Always use prepared statements for SQL queries",
  type: "learning",
  tags: ["security", "database"],
  metadata: { source: "code-review" }
})
```

**Memory Types:**
- `preference` — User likes, dislikes, and preferences
- `decision` — Important choices and their rationale
- `learning` — Technical insights and discoveries
- `context` — Project info, configurations, and environment details

### `memory_stats`

Get an overview of your stored memories.

```
memory_stats()
// → { totalMemories: 47, byType: { preference: 12, decision: 15, ... }, topTags: [...] }
```

---

## ⚙️ Configuration

ClawBrain is configured via OpenClaw's plugin config:

```json
{
  "plugins": {
    "entries": {
      "clawbrain": {
        "enabled": true,
        "config": {
          "dataDir": "~/.clawbrain",
          "maxResults": 10,
          "autoCapture": true
        }
      }
    }
  }
}
```

| Setting | Default | Description |
|---------|---------|-------------|
| `dataDir` | `~/.clawbrain` | Where memory files are stored |
| `maxResults` | `10` | Default max results for recall/search |
| `autoCapture` | `true` | Auto-capture observations from conversations |

---

## 📁 Data Storage

All data lives in `~/.clawbrain/`:

```
~/.clawbrain/
├── memories.json     # All memories (JSON array)
└── sessions/         # Session summaries
    ├── sess_xxx.json
    └── sess_yyy.json
```

**Backup**: Just copy `~/.clawbrain/memories.json`. It's plain JSON.

**Export**: The storage engine has `exportAll()` and `importMemories()` methods.

---

## 📦 API Exports

ClawBrain exports its core modules for programmatic use:

```ts
import { ClawBrainStorage } from "clawbrain";
import { searchMemories, recallContext } from "clawbrain";
import type { Memory, MemoryType, MemorySearchResult } from "clawbrain";
```

### Storage API

```ts
const store = new ClawBrainStorage({ dataDir: "/path/to/data" });
await store.init();

// CRUD
const mem = await store.save("content", "learning", { tags: ["tag1"] });
const found = await store.get(mem.id);
await store.update(mem.id, { content: "updated" });
await store.delete(mem.id);

// Bulk
const all = await store.getAll();
const stats = await store.getStats();
const exported = await store.exportAll();
await store.importMemories(jsonString);
await store.prune(90); // Remove memories older than 90 days
```

### Search API

```ts
import { searchMemories, recallContext } from "clawbrain";

// Keyword search
const results = searchMemories("authentication", memories, {
  limit: 10,
  types: ["decision"],
  tags: ["security"],
  minScore: 0.05,
});

// Context recall
const relevant = recallContext("Working on the login page", memories, 10);
```

---

## 🆚 vs MoltBrain

| | ClawBrain | MoltBrain |
|---|---|---|
| **Dependencies** | Zero (just Node.js) | ChromaDB, SQLite, Bun |
| **Setup** | Clone + enable | Complex worker service |
| **Storage** | JSON files (human-readable) | SQLite + vector DB |
| **Search** | TF-IDF + phrase matching | Embedding vectors |
| **Web UI** | Not yet | localhost:37777 |
| **Lines of code** | ~600 | ~5000+ |
| **Status** | Working | Stub implementations |

ClawBrain trades vector search precision for simplicity and reliability. For most agent memory use cases, TF-IDF with recency/popularity boosts works great.

---

## 🧪 Testing

```bash
# Run the test suite
node --test tests/clawbrain.test.mjs
```

Tests cover:
- Tokenization and stop word removal
- TF-IDF scoring and relevance ranking
- Bigram phrase matching
- Storage CRUD operations
- Disk persistence and reload
- Type and tag filtering
- Edge cases (empty inputs, special chars, large content)
- Integration: storage + search together

---

## 🤝 Contributing

1. Fork the repo
2. Create a feature branch (`git checkout -b feat/amazing-feature`)
3. Write tests for your changes
4. Run the test suite (`node --test tests/clawbrain.test.mjs`)
5. Commit and push
6. Open a PR

### Ideas for contribution:
- [ ] Web viewer UI
- [ ] SQLite storage backend (optional)
- [ ] Vector embedding search (optional, via OpenAI/local models)
- [ ] Memory deduplication
- [ ] Auto-summarization of old memories
- [ ] Memory decay (reduce relevance of untouched memories over time)
- [ ] CLI tool (`clawbrain stats`, `clawbrain search`, `clawbrain export`)

---

## 📋 Requirements

- **Node.js 18+**
- **OpenClaw 2026.1.0+**

---

## 📄 License

MIT — do whatever you want with it.

---

<div align="center">

**Built for the [OpenClaw](https://github.com/openclaw/openclaw) community** 🦞

*Your AI assistant should remember what matters.*

</div>
