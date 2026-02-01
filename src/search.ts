import { Memory, MemoryWithScore, MemoryType, SearchResult, RecallResult } from './types.js';
import { StorageEngine } from './storage.js';
import { tokenize, calculateTFIDF, calculateIDF } from './utils.js';

export class SearchEngine {
  private storage: StorageEngine;

  constructor(storage: StorageEngine) {
    this.storage = storage;
  }

  /**
   * Search memories using keyword query
   */
  async searchMemories(
    query: string,
    options: {
      limit?: number;
      types?: MemoryType[];
      minScore?: number;
    } = {}
  ): Promise<SearchResult> {
    const { limit = 20, types, minScore = 0.01 } = options;

    // Get all memories or filter by type
    let memories = this.storage.getAllMemories();
    if (types && types.length > 0) {
      memories = memories.filter(memory => types.includes(memory.type));
    }

    if (memories.length === 0) {
      return {
        memories: [],
        count: 0,
        query
      };
    }

    // Tokenize query and all memory content
    const queryTokens = tokenize(query);
    if (queryTokens.length === 0) {
      return {
        memories: [],
        count: 0,
        query
      };
    }

    const memoryTokens = memories.map(memory => {
      // Combine content with tags for better searchability
      const searchText = [
        memory.content,
        ...(memory.tags || [])
      ].join(' ');
      return tokenize(searchText);
    });

    // Calculate IDF for the corpus
    const idf = calculateIDF(memoryTokens);

    // Score each memory against the query
    const scoredMemories: MemoryWithScore[] = [];
    for (let i = 0; i < memories.length; i++) {
      const memory = memories[i];
      const score = calculateTFIDF(queryTokens, memoryTokens[i], idf);

      if (score >= minScore) {
        scoredMemories.push({
          ...memory,
          score: Math.round(score * 1000) / 1000 // Round to 3 decimal places
        });

        // Update access count
        await this.storage.incrementAccessCount(memory.id);
      }
    }

    // Sort by relevance score (descending) and limit results
    const sortedMemories = scoredMemories
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    return {
      memories: sortedMemories,
      count: sortedMemories.length,
      query
    };
  }

  /**
   * Recall relevant context based on input text
   */
  async recallContext(
    context: string,
    options: {
      maxResults?: number;
      minScore?: number;
      boostRecent?: boolean;
    } = {}
  ): Promise<RecallResult> {
    const { maxResults = 10, minScore = 0.02, boostRecent = true } = options;

    const memories = this.storage.getAllMemories();
    if (memories.length === 0) {
      return {
        memories: [],
        count: 0,
        context
      };
    }

    // Tokenize context
    const contextTokens = tokenize(context);
    if (contextTokens.length === 0) {
      return {
        memories: [],
        count: 0,
        context
      };
    }

    // Tokenize all memory content
    const memoryTokens = memories.map(memory => {
      const searchText = [
        memory.content,
        ...(memory.tags || [])
      ].join(' ');
      return tokenize(searchText);
    });

    // Calculate IDF for the corpus
    const idf = calculateIDF(memoryTokens);

    // Score each memory for relevance
    const scoredMemories: MemoryWithScore[] = [];
    const now = new Date().getTime();

    for (let i = 0; i < memories.length; i++) {
      const memory = memories[i];
      let score = calculateTFIDF(contextTokens, memoryTokens[i], idf);

      // Boost recent memories if enabled
      if (boostRecent && score > 0) {
        const memoryAge = now - new Date(memory.createdAt).getTime();
        const daysSinceCreated = memoryAge / (1000 * 60 * 60 * 24);
        const recencyBoost = Math.exp(-daysSinceCreated / 30); // Decay over ~30 days
        score *= (1 + recencyBoost * 0.2); // Up to 20% boost for recent memories
      }

      // Boost frequently accessed memories
      if (memory.accessCount > 0) {
        const accessBoost = Math.log(memory.accessCount + 1) * 0.1;
        score *= (1 + accessBoost);
      }

      if (score >= minScore) {
        scoredMemories.push({
          ...memory,
          score: Math.round(score * 1000) / 1000
        });

        // Update access count
        await this.storage.incrementAccessCount(memory.id);
      }
    }

    // Sort by relevance score and limit results
    const sortedMemories = scoredMemories
      .sort((a, b) => b.score - a.score)
      .slice(0, maxResults);

    return {
      memories: sortedMemories,
      count: sortedMemories.length,
      context
    };
  }

  /**
   * Find similar memories to a given memory
   */
  async findSimilarMemories(
    memoryId: string,
    options: {
      limit?: number;
      minScore?: number;
      excludeSelf?: boolean;
    } = {}
  ): Promise<MemoryWithScore[]> {
    const { limit = 5, minScore = 0.05, excludeSelf = true } = options;

    const targetMemory = this.storage.getMemoryById(memoryId);
    if (!targetMemory) {
      return [];
    }

    const memories = this.storage.getAllMemories();
    const targetTokens = tokenize(targetMemory.content);

    if (targetTokens.length === 0) {
      return [];
    }

    // Tokenize all memory content
    const memoryTokens = memories.map(memory => {
      const searchText = [
        memory.content,
        ...(memory.tags || [])
      ].join(' ');
      return tokenize(searchText);
    });

    // Calculate IDF for the corpus
    const idf = calculateIDF(memoryTokens);

    // Score each memory for similarity
    const scoredMemories: MemoryWithScore[] = [];

    for (let i = 0; i < memories.length; i++) {
      const memory = memories[i];
      
      // Skip self if requested
      if (excludeSelf && memory.id === memoryId) {
        continue;
      }

      const score = calculateTFIDF(targetTokens, memoryTokens[i], idf);

      if (score >= minScore) {
        scoredMemories.push({
          ...memory,
          score: Math.round(score * 1000) / 1000
        });
      }
    }

    // Sort by similarity score and limit results
    return scoredMemories
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  /**
   * Get trending memories based on recent access
   */
  getTrendingMemories(options: { limit?: number; days?: number } = {}): Memory[] {
    const { limit = 10, days = 7 } = options;
    
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);

    return this.storage.getAllMemories()
      .filter(memory => new Date(memory.updatedAt) >= cutoffDate)
      .sort((a, b) => b.accessCount - a.accessCount)
      .slice(0, limit);
  }

  /**
   * Get memory statistics by type
   */
  getSearchStats(): {
    totalMemories: number;
    averageContentLength: number;
    mostAccessedMemory?: Memory;
    recentlyUpdated: Memory[];
  } {
    const memories = this.storage.getAllMemories();
    
    if (memories.length === 0) {
      return {
        totalMemories: 0,
        averageContentLength: 0,
        recentlyUpdated: []
      };
    }

    const totalContentLength = memories.reduce(
      (sum, memory) => sum + memory.content.length,
      0
    );

    const mostAccessedMemory = memories.reduce((max, memory) =>
      memory.accessCount > max.accessCount ? memory : max
    );

    const recentlyUpdated = memories
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 5);

    return {
      totalMemories: memories.length,
      averageContentLength: Math.round(totalContentLength / memories.length),
      mostAccessedMemory: mostAccessedMemory.accessCount > 0 ? mostAccessedMemory : undefined,
      recentlyUpdated
    };
  }
}