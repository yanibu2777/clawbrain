/**
 * ClawBrain Utilities
 * Tokenization, scoring, and helper functions
 */

import { randomUUID } from "node:crypto";

/** Common English stop words to filter out during search */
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

/**
 * Tokenize text into lowercase words, removing stop words and punctuation
 */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s'-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

/**
 * Calculate term frequency for a list of tokens
 */
export function termFrequency(tokens: string[]): Map<string, number> {
  const freq = new Map<string, number>();
  const total = tokens.length || 1;
  for (const token of tokens) {
    freq.set(token, (freq.get(token) || 0) + 1);
  }
  // Normalize by total tokens
  for (const [term, count] of freq) {
    freq.set(term, count / total);
  }
  return freq;
}

/**
 * Calculate inverse document frequency for a term across documents
 */
export function inverseDocFrequency(
  term: string,
  documents: string[][],
): number {
  const docsWithTerm = documents.filter((doc) => doc.includes(term)).length;
  if (docsWithTerm === 0) return 0;
  return Math.log((documents.length + 1) / (docsWithTerm + 1)) + 1;
}

/**
 * Calculate TF-IDF score between a query and a document
 * within the context of a corpus
 */
export function tfidfScore(
  queryTokens: string[],
  docTokens: string[],
  allDocTokens: string[][],
): number {
  if (queryTokens.length === 0 || docTokens.length === 0) return 0;

  const docTf = termFrequency(docTokens);
  let score = 0;

  for (const term of queryTokens) {
    const tf = docTf.get(term) || 0;
    const idf = inverseDocFrequency(term, allDocTokens);
    score += tf * idf;
  }

  // Normalize by query length
  return score / queryTokens.length;
}

/**
 * Calculate a simple bigram overlap bonus for phrase matching
 */
export function bigramBonus(query: string, content: string): number {
  const qLower = query.toLowerCase();
  const cLower = content.toLowerCase();
  const qWords = qLower.split(/\s+/).filter((w) => w.length > 1);

  if (qWords.length < 2) return 0;

  let matches = 0;
  for (let i = 0; i < qWords.length - 1; i++) {
    const bigram = qWords[i] + " " + qWords[i + 1];
    if (cLower.includes(bigram)) matches++;
  }

  return matches / (qWords.length - 1) * 0.3; // Max 0.3 bonus
}

/**
 * Generate a unique memory ID
 */
export function generateId(): string {
  return `mem_${Date.now()}_${randomUUID().slice(0, 8)}`;
}

/**
 * Get ISO timestamp string
 */
export function nowISO(): string {
  return new Date().toISOString();
}

/**
 * Clamp a number between min and max
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
