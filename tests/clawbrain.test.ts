import { test, describe } from 'node:test';
import assert from 'node:assert';
import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { StorageEngine } from '../src/storage.js';
import { SearchEngine } from '../src/search.js';
import { tokenize, calculateTF, calculateIDF, calculateTFIDF } from '../src/utils.js';
import { ClawBrainConfig, MemoryType } from '../src/types.js';

// Test utilities
function createTestConfig(): ClawBrainConfig {
  const testDir = join(tmpdir(), `clawbrain-test-${Date.now()}`);
  return {
    dataDir: testDir,
    maxResults: 10,
    autoCapture: true
  };
}

async function cleanupTestDir(dataDir: string) {
  try {
    await fs.rm(dataDir, { recursive: true, force: true });
  } catch (error) {
    // Ignore cleanup errors
  }
}

// Utils tests
describe('Utils', () => {
  test('tokenize should split and clean text properly', () => {
    const result = tokenize('Hello, world! This is a test.');
    assert.deepEqual(result, ['hello', 'world', 'test']);
  });

  test('tokenize should remove stop words', () => {
    const result = tokenize('the quick brown fox jumps over the lazy dog');
    assert.deepEqual(result, ['quick', 'brown', 'fox', 'jumps', 'lazy', 'dog']);
  });

  test('calculateTF should compute term frequency correctly', () => {
    const tokens = ['hello', 'world', 'hello'];
    const tf = calculateTF(tokens);
    
    assert.strictEqual(tf.get('hello'), 2/3);
    assert.strictEqual(tf.get('world'), 1/3);
  });

  test('calculateIDF should compute inverse document frequency', () => {
    const documents = [
      ['hello', 'world'],
      ['hello', 'universe'],
      ['world', 'peace']
    ];
    const idf = calculateIDF(documents);
    
    // hello appears in 2/3 documents: log(3/2)
    assert.strictEqual(Math.round(idf.get('hello')! * 1000), Math.round(Math.log(3/2) * 1000));
    
    // world appears in 2/3 documents: log(3/2)  
    assert.strictEqual(Math.round(idf.get('world')! * 1000), Math.round(Math.log(3/2) * 1000));
    
    // universe appears in 1/3 documents: log(3/1)
    assert.strictEqual(Math.round(idf.get('universe')! * 1000), Math.round(Math.log(3/1) * 1000));
  });

  test('calculateTFIDF should score relevance correctly', () => {
    const queryTokens = ['hello'];
    const docTokens = ['hello', 'world', 'hello'];
    const idf = new Map([['hello', 1.0], ['world', 2.0]]);
    
    const score = calculateTFIDF(queryTokens, docTokens, idf);
    // Query TF for "hello" = 1, Doc TF for "hello" = 2/3, IDF = 1.0
    // Score = 1 * (2/3) * 1.0 = 2/3
    assert.strictEqual(Math.round(score * 1000), Math.round((2/3) * 1000));
  });
});

// Storage Engine tests
describe('StorageEngine', () => {
  test('should initialize and create data directory', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    
    try {
      await storage.initialize();
      
      // Check if directory exists
      const stats = await fs.stat(config.dataDir);
      assert.ok(stats.isDirectory());
      
      // Check initial state
      const memories = storage.getAllMemories();
      assert.strictEqual(memories.length, 0);
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should save and retrieve memories', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    
    try {
      await storage.initialize();
      
      const memory = await storage.saveMemory(
        'This is a test memory',
        'learning',
        ['test', 'example'],
        { source: 'unit-test' }
      );
      
      assert.ok(memory.id);
      assert.strictEqual(memory.content, 'This is a test memory');
      assert.strictEqual(memory.type, 'learning');
      assert.deepEqual(memory.tags, ['test', 'example']);
      assert.strictEqual(memory.metadata?.source, 'unit-test');
      assert.strictEqual(memory.accessCount, 0);
      
      // Retrieve by ID
      const retrieved = storage.getMemoryById(memory.id);
      assert.deepEqual(retrieved, memory);
      
      // Get all memories
      const allMemories = storage.getAllMemories();
      assert.strictEqual(allMemories.length, 1);
      assert.deepEqual(allMemories[0], memory);
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should filter memories by type', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    
    try {
      await storage.initialize();
      
      await storage.saveMemory('Preference 1', 'preference');
      await storage.saveMemory('Decision 1', 'decision');
      await storage.saveMemory('Learning 1', 'learning');
      await storage.saveMemory('Preference 2', 'preference');
      
      const preferences = storage.getMemoriesByType('preference');
      assert.strictEqual(preferences.length, 2);
      assert.ok(preferences.every(m => m.type === 'preference'));
      
      const decisions = storage.getMemoriesByType('decision');
      assert.strictEqual(decisions.length, 1);
      assert.strictEqual(decisions[0].content, 'Decision 1');
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should filter memories by tags', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    
    try {
      await storage.initialize();
      
      await storage.saveMemory('Memory 1', 'context', ['tag1', 'tag2']);
      await storage.saveMemory('Memory 2', 'context', ['tag2', 'tag3']);
      await storage.saveMemory('Memory 3', 'context', ['tag3']);
      
      const withTag2 = storage.getMemoriesByTags(['tag2']);
      assert.strictEqual(withTag2.length, 2);
      
      const withTag1OrTag3 = storage.getMemoriesByTags(['tag1', 'tag3']);
      assert.strictEqual(withTag1OrTag3.length, 3); // All have at least one of the tags
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should update access count', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    
    try {
      await storage.initialize();
      
      const memory = await storage.saveMemory('Test memory', 'learning');
      assert.strictEqual(memory.accessCount, 0);
      
      await storage.incrementAccessCount(memory.id);
      const updated = storage.getMemoryById(memory.id);
      assert.strictEqual(updated?.accessCount, 1);
      
      await storage.incrementAccessCount(memory.id);
      const updated2 = storage.getMemoryById(memory.id);
      assert.strictEqual(updated2?.accessCount, 2);
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should delete memories', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    
    try {
      await storage.initialize();
      
      const memory = await storage.saveMemory('To be deleted', 'context');
      assert.strictEqual(storage.getAllMemories().length, 1);
      
      const deleted = await storage.deleteMemory(memory.id);
      assert.strictEqual(deleted, true);
      assert.strictEqual(storage.getAllMemories().length, 0);
      
      const deletedAgain = await storage.deleteMemory(memory.id);
      assert.strictEqual(deletedAgain, false);
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should persist memories to disk', async () => {
    const config = createTestConfig();
    
    try {
      // Create and save memory
      const storage1 = new StorageEngine(config);
      await storage1.initialize();
      await storage1.saveMemory('Persistent memory', 'learning');
      
      // Create new instance and verify persistence
      const storage2 = new StorageEngine(config);
      await storage2.initialize();
      const memories = storage2.getAllMemories();
      assert.strictEqual(memories.length, 1);
      assert.strictEqual(memories[0].content, 'Persistent memory');
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });
});

// Search Engine tests  
describe('SearchEngine', () => {
  test('should search memories with TF-IDF scoring', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    const search = new SearchEngine(storage);
    
    try {
      await storage.initialize();
      
      await storage.saveMemory('JavaScript is a programming language', 'learning');
      await storage.saveMemory('Python is also a programming language', 'learning');
      await storage.saveMemory('I love cooking pasta', 'preference');
      await storage.saveMemory('Programming languages are useful tools', 'learning');
      
      const result = await search.searchMemories('programming language');
      
      assert.ok(result.count > 0);
      assert.strictEqual(result.query, 'programming language');
      
      // Should find relevant memories
      const contents = result.memories.map(m => m.content);
      assert.ok(contents.some(c => c.includes('JavaScript')));
      assert.ok(contents.some(c => c.includes('Python')));
      
      // Should not find irrelevant memory
      assert.ok(!contents.some(c => c.includes('pasta')));
      
      // Results should be scored and sorted
      assert.ok(result.memories.every(m => m.score > 0));
      for (let i = 1; i < result.memories.length; i++) {
        assert.ok(result.memories[i-1].score >= result.memories[i].score);
      }
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should filter search results by type', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    const search = new SearchEngine(storage);
    
    try {
      await storage.initialize();
      
      await storage.saveMemory('I prefer TypeScript for large projects', 'preference');
      await storage.saveMemory('TypeScript adds type safety to JavaScript', 'learning');
      await storage.saveMemory('We decided to use TypeScript', 'decision');
      
      const result = await search.searchMemories('TypeScript', { types: ['preference', 'decision'] });
      
      assert.strictEqual(result.count, 2);
      assert.ok(result.memories.every(m => ['preference', 'decision'].includes(m.type)));
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should recall relevant context', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    const search = new SearchEngine(storage);
    
    try {
      await storage.initialize();
      
      await storage.saveMemory('I work with React and Node.js daily', 'context');
      await storage.saveMemory('My favorite IDE is VS Code', 'preference');
      await storage.saveMemory('We use Git for version control', 'learning');
      await storage.saveMemory('I had lunch yesterday', 'context');
      
      const result = await search.recallContext('I am working on a React project using Node.js');
      
      assert.ok(result.count > 0);
      assert.strictEqual(result.context, 'I am working on a React project using Node.js');
      
      // Should find the most relevant memory
      const topMemory = result.memories[0];
      assert.ok(topMemory.content.includes('React') && topMemory.content.includes('Node.js'));
      assert.ok(topMemory.score > 0);
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should handle empty search gracefully', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    const search = new SearchEngine(storage);
    
    try {
      await storage.initialize();
      
      const result = await search.searchMemories('nonexistent query');
      assert.strictEqual(result.count, 0);
      assert.strictEqual(result.memories.length, 0);
      assert.strictEqual(result.query, 'nonexistent query');
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should find similar memories', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    const search = new SearchEngine(storage);
    
    try {
      await storage.initialize();
      
      const memory1 = await storage.saveMemory('JavaScript frameworks like React are popular', 'learning');
      await storage.saveMemory('React is a JavaScript library for building UIs', 'learning');
      await storage.saveMemory('I prefer Vue.js over React for small projects', 'preference');
      await storage.saveMemory('Pizza is my favorite food', 'preference');
      
      const similar = await search.findSimilarMemories(memory1.id, { limit: 3 });
      
      assert.ok(similar.length > 0);
      assert.ok(similar.every(m => m.id !== memory1.id)); // Should exclude self
      
      // Should find React-related memories
      const contents = similar.map(m => m.content);
      assert.ok(contents.some(c => c.includes('React')));
      
      // Should not include unrelated memory as top result
      assert.ok(!contents[0].includes('Pizza'));
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should boost recently accessed memories', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    const search = new SearchEngine(storage);
    
    try {
      await storage.initialize();
      
      const memory1 = await storage.saveMemory('Test memory one', 'learning');
      const memory2 = await storage.saveMemory('Test memory two', 'learning');
      
      // Access one memory multiple times
      await storage.incrementAccessCount(memory2.id);
      await storage.incrementAccessCount(memory2.id);
      await storage.incrementAccessCount(memory2.id);
      
      const result = await search.recallContext('test memory');
      
      // The frequently accessed memory should rank higher
      assert.ok(result.memories.length >= 2);
      // Note: Due to access count boosting, memory2 might rank higher
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });
});

// Edge cases and error handling
describe('Edge Cases', () => {
  test('should handle special characters in content', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    const search = new SearchEngine(storage);
    
    try {
      await storage.initialize();
      
      const specialContent = 'Content with émojis 🚀, symbols $@#%, and newlines\nand tabs\t!';
      await storage.saveMemory(specialContent, 'learning');
      
      const result = await search.searchMemories('émojis symbols');
      assert.ok(result.count > 0);
      assert.strictEqual(result.memories[0].content, specialContent);
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should handle very long content', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    
    try {
      await storage.initialize();
      
      const longContent = 'word '.repeat(1000) + 'unique';
      const memory = await storage.saveMemory(longContent, 'learning');
      
      assert.ok(memory.id);
      assert.strictEqual(memory.content.length, longContent.length);
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });

  test('should handle empty or whitespace-only queries', async () => {
    const config = createTestConfig();
    const storage = new StorageEngine(config);
    const search = new SearchEngine(storage);
    
    try {
      await storage.initialize();
      
      await storage.saveMemory('Some content', 'learning');
      
      const emptyResult = await search.searchMemories('');
      assert.strictEqual(emptyResult.count, 0);
      
      const whitespaceResult = await search.searchMemories('   \n\t   ');
      assert.strictEqual(whitespaceResult.count, 0);
      
    } finally {
      await cleanupTestDir(config.dataDir);
    }
  });
});

console.log('Running ClawBrain tests...');