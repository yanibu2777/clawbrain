# OpenClaw Integration Guide

This guide covers ClawBrain's integration with OpenClaw, including installation, configuration, and usage patterns.

## Prerequisites

- OpenClaw version ≥ 2026.1.0
- Node.js version ≥ 18.0.0 (for TypeScript compilation)

## Installation Methods

### Method 1: Direct Plugin Install (Recommended)
```bash
openclaw plugin install github:yanibu2777/clawbrain
```

### Method 2: Local Development Install
```bash
git clone https://github.com/yanibu2777/clawbrain.git
cd clawbrain
npm install
openclaw plugin install .
```

### Method 3: Manual Installation
```bash
# Download and extract to extensions directory
mkdir -p ~/.openclaw/extensions/clawbrain
# Copy ClawBrain files to that directory
openclaw plugin refresh
```

## Plugin Structure

ClawBrain follows OpenClaw's plugin architecture:

```
clawbrain/
├── openclaw.plugin.json     # Plugin manifest
├── package.json            # NPM package definition  
├── src/
│   ├── index.ts            # Main plugin entry
│   ├── storage.ts          # Storage engine
│   ├── search.ts           # Search engine
│   ├── types.ts            # TypeScript interfaces
│   └── utils.ts            # Utilities
└── tests/                  # Test suite
```

## Plugin Manifest

The `openclaw.plugin.json` file defines the plugin metadata:

```json
{
  "id": "clawbrain",
  "name": "ClawBrain Memory",
  "description": "Long-term memory layer that learns and recalls your context automatically",
  "version": "1.0.0",
  "kind": "extension",
  "configSchema": {
    "type": "object",
    "additionalProperties": false,
    "properties": {
      "dataDir": {
        "type": "string",
        "description": "Storage directory",
        "default": "~/.clawbrain"
      },
      "maxResults": {
        "type": "number", 
        "description": "Default max search results",
        "default": 10
      },
      "autoCapture": {
        "type": "boolean",
        "description": "Auto-capture from conversations", 
        "default": true
      }
    }
  }
}
```

## Tool Registration

ClawBrain registers three tools with the OpenClaw plugin API:

### 1. recall_context
```typescript
api.registerTool({
  name: "recall_context",
  label: "Recall Context",
  description: "Given current context text, find relevant stored memories using TF-IDF similarity scoring",
  parameters: Type.Object({
    context: Type.String({ 
      description: "The current context text to find relevant memories for" 
    }),
    maxResults: Type.Optional(Type.Number({ 
      description: "Maximum number of memories to return", 
      default: 10,
      minimum: 1,
      maximum: 50
    })),
  }),
  async execute(_toolCallId, params) {
    // Implementation
  }
});
```

### 2. search_memories
```typescript
api.registerTool({
  name: "search_memories",
  label: "Search Memories", 
  description: "Keyword search through all stored memories with TF-IDF scoring",
  parameters: Type.Object({
    query: Type.String({ 
      description: "Search query string" 
    }),
    limit: Type.Optional(Type.Number({ 
      description: "Maximum number of results to return",
      default: 20,
      minimum: 1, 
      maximum: 100
    })),
    types: Type.Optional(Type.Array(
      Type.Union([
        Type.Literal("preference"),
        Type.Literal("decision"),
        Type.Literal("learning"), 
        Type.Literal("context"),
      ]),
      { description: "Filter by memory types" }
    )),
  }),
  async execute(_toolCallId, params) {
    // Implementation
  }
});
```

### 3. save_memory
```typescript
api.registerTool({
  name: "save_memory",
  label: "Save Memory",
  description: "Store a new memory entry with content, type, and optional metadata",
  parameters: Type.Object({
    content: Type.String({ 
      description: "The information content to remember" 
    }),
    type: Type.Union([
      Type.Literal("preference"),
      Type.Literal("decision"),
      Type.Literal("learning"),
      Type.Literal("context"),
    ], { 
      description: "Type of memory" 
    }),
    tags: Type.Optional(Type.Array(
      Type.String(),
      { description: "Optional tags for categorization" }
    )),
    metadata: Type.Optional(Type.Record(
      Type.String(), 
      Type.Unknown(),
      { description: "Additional metadata" }
    )),
  }),
  async execute(_toolCallId, params) {
    // Implementation
  }
});
```

## Error Handling

ClawBrain implements robust error handling for OpenClaw integration:

```typescript
async execute(_toolCallId, params) {
  try {
    const result = await searchEngine.searchMemories(params.query, {
      limit: params.limit || 20,
      types: params.types as MemoryType[] | undefined
    });
    
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      details: result,
    };
  } catch (error) {
    const errorResult = {
      error: 'Failed to search memories',
      message: error instanceof Error ? error.message : 'Unknown error',
      results: [],
      count: 0,
      query: params.query
    };
    
    return {
      content: [{ type: "text", text: JSON.stringify(errorResult, null, 2) }],
      details: errorResult,
    };
  }
}
```

## Configuration

### Default Configuration
ClawBrain uses these defaults when no configuration is provided:

```typescript
function getDefaultConfig(): ClawBrainConfig {
  return {
    dataDir: '~/.clawbrain',
    maxResults: 10,
    autoCapture: true
  };
}
```

### Future Configuration Support
When OpenClaw adds full config schema support, ClawBrain will automatically pick up user configurations from the plugin settings.

## Storage Integration

### Directory Structure
ClawBrain creates this directory structure in the user's home directory:

```
~/.clawbrain/
├── memories.json          # Main memory store
└── sessions/             # Session summaries (future feature)
    ├── session_001.json
    └── session_002.json
```

### Data Persistence
- **Atomic writes**: Temporary files prevent corruption
- **JSON format**: Human-readable and debuggable
- **Automatic backup**: Previous version kept as `.bak`
- **Cross-platform**: Works on macOS, Linux, and Windows

## Agent Usage Patterns

### Automatic Context Recall
The AI agent can automatically use ClawBrain to recall relevant context:

```typescript
// Agent sees new conversation context
const context = "I'm working on a React project with TypeScript";

// Automatically recall relevant memories
const memories = await recall_context(context, { maxResults: 5 });

// Use memories to inform responses
if (memories.count > 0) {
  // Include relevant context in response
}
```

### Proactive Memory Saving
The AI can save important information automatically:

```typescript
// User shares important preference
const userInput = "I prefer to use PostgreSQL for all my database needs";

// Save as preference
await save_memory(
  userInput,
  "preference", 
  ["database", "postgresql"],
  { confidence: "high", source: "user-stated" }
);
```

### Smart Search Integration
The AI can search memories to answer questions:

```typescript
// User asks about past decisions
const userQuestion = "What database did we choose for the last project?";

// Search decision memories
const results = await search_memories("database project", { 
  types: ["decision"],
  limit: 5 
});
```

## Debugging and Monitoring

### Console Logging
ClawBrain provides detailed console logging for debugging:

```
[ClawBrain] Extension register() called
[ClawBrain] Initializing storage engine...
[ClawBrain] Initializing search engine...
[ClawBrain] Successfully initialized
[ClawBrain] Registering recall_context tool
[ClawBrain] recall_context registered
[ClawBrain] Current stats: 42 memories, last updated: 2026-01-31T15:30:00.000Z
```

### Storage Statistics
Monitor ClawBrain usage through storage stats:

```typescript
const stats = storage.getStats();
console.log(`Total memories: ${stats.totalMemories}`);
console.log(`Memory breakdown:`, stats.memoryTypes);
console.log(`Storage size: ${stats.storageSize} bytes`);
```

## Performance Considerations

### Memory Usage
- ClawBrain loads all memories into memory on startup
- For large datasets (>10,000 memories), consider periodic cleanup
- Memory usage is approximately 1KB per memory on average

### Search Performance
- TF-IDF search scales O(n×m) where n = memories, m = query terms
- Performance remains good up to ~50,000 memories
- Consider search result limits for large datasets

### I/O Performance
- Atomic writes add slight overhead for safety
- JSON parsing is fast for typical memory stores
- Consider SSD storage for best performance

## Troubleshooting

### Common Issues

#### Plugin Not Loading
```bash
# Check plugin status
openclaw plugin list

# Refresh plugin cache
openclaw plugin refresh

# Check OpenClaw logs for errors
openclaw logs
```

#### Storage Permission Errors
```bash
# Check directory permissions
ls -la ~/.clawbrain/

# Fix permissions if needed
chmod 755 ~/.clawbrain/
chmod 644 ~/.clawbrain/memories.json
```

#### Memory Corruption
```bash
# ClawBrain automatically creates backups
cp ~/.clawbrain/memories.json.bak ~/.clawbrain/memories.json

# Or reset storage
rm -rf ~/.clawbrain/
# Plugin will recreate on next use
```

### Diagnostic Commands

```bash
# Check memory store integrity
node -e "console.log(JSON.parse(require('fs').readFileSync(process.env.HOME + '/.clawbrain/memories.json', 'utf8')))"

# Count memories
node -e "console.log(JSON.parse(require('fs').readFileSync(process.env.HOME + '/.clawbrain/memories.json', 'utf8')).memories.length)"

# Check storage size
du -h ~/.clawbrain/
```

## Best Practices

### Memory Management
1. **Regular cleanup**: Remove obsolete memories periodically
2. **Meaningful tags**: Use consistent tagging for better search
3. **Appropriate types**: Choose the right memory type for content
4. **Concise content**: Keep memories focused and relevant

### Agent Integration
1. **Context-aware recalls**: Use current conversation context
2. **Proactive saving**: Save important decisions and preferences automatically  
3. **Smart search**: Use type filters to narrow results
4. **Error handling**: Always handle tool failures gracefully

### Performance Optimization
1. **Limit results**: Use appropriate limits for search operations
2. **Filter early**: Use type and tag filters to reduce search space
3. **Monitor growth**: Keep an eye on memory store size
4. **Batch operations**: Group related memory operations when possible

## Security Considerations

### Data Privacy
- All memories are stored locally
- No external network requests made
- User has full control over stored data
- Standard filesystem permissions apply

### Access Control
- ClawBrain runs with user permissions only
- No elevated privileges required
- Memory files use standard user access controls
- Safe to use in multi-user environments

---

For more details, see the main [README](../../README.md) or visit the [GitHub repository](https://github.com/yanibu2777/clawbrain).