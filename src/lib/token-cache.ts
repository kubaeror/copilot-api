import crypto from "node:crypto"

interface CacheEntry<T> {
  value: T
  timestamp: number
  accessCount: number
}

interface CacheStats {
  hits: number
  misses: number
  evictions: number
  size: number
  hitRate: number
}

export interface CacheConfig {
  maxSize?: number
  ttlMs?: number
}

/**
 * LRU Cache with TTL support for token counts
 */
export class TokenCache<T = unknown> {
  private cache: Map<string, CacheEntry<T>>
  private maxSize: number
  private ttlMs: number
  private hits = 0
  private misses = 0
  private evictions = 0

  constructor(config: CacheConfig = {}) {
    this.cache = new Map()
    this.maxSize = config.maxSize || 1000
    this.ttlMs = config.ttlMs || 1000 * 60 * 60 // 1 hour default
  }

  /**
   * Get value from cache
   */
  get(key: string): T | undefined {
    const entry = this.cache.get(key)

    if (!entry) {
      this.misses++
      return undefined
    }

    // Check if entry has expired
    const now = Date.now()
    if (now - entry.timestamp > this.ttlMs) {
      this.cache.delete(key)
      this.misses++
      return undefined
    }

    // Update access count for LRU
    entry.accessCount++
    this.hits++
    return entry.value
  }

  /**
   * Set value in cache
   */
  set(key: string, value: T): void {
    // Check if we need to evict
    if (!this.cache.has(key) && this.cache.size >= this.maxSize) {
      this.evictLRU()
    }

    this.cache.set(key, {
      value,
      timestamp: Date.now(),
      accessCount: 0,
    })
  }

  /**
   * Check if key exists and is valid
   */
  has(key: string): boolean {
    return this.get(key) !== undefined
  }

  /**
   * Delete entry from cache
   */
  delete(key: string): boolean {
    return this.cache.delete(key)
  }

  /**
   * Clear all entries
   */
  clear(): void {
    this.cache.clear()
    this.hits = 0
    this.misses = 0
    this.evictions = 0
  }

  /**
   * Get cache statistics
   */
  getStats(): CacheStats {
    const total = this.hits + this.misses
    return {
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      size: this.cache.size,
      hitRate: total > 0 ? this.hits / total : 0,
    }
  }

  /**
   * Clean expired entries
   */
  cleanup(): number {
    const now = Date.now()
    let cleaned = 0

    for (const [key, entry] of this.cache.entries()) {
      if (now - entry.timestamp > this.ttlMs) {
        this.cache.delete(key)
        cleaned++
      }
    }

    return cleaned
  }

  /**
   * Get current cache size
   */
  get size(): number {
    return this.cache.size
  }

  /**
   * Evict least recently used entry
   */
  private evictLRU(): void {
    let lruKey: string | null = null
    let minAccessCount = Number.POSITIVE_INFINITY
    let oldestTimestamp = Number.POSITIVE_INFINITY

    // Find LRU entry (lowest access count, then oldest)
    for (const [key, entry] of this.cache.entries()) {
      if (
        entry.accessCount < minAccessCount
        || (entry.accessCount === minAccessCount
          && entry.timestamp < oldestTimestamp)
      ) {
        lruKey = key
        minAccessCount = entry.accessCount
        oldestTimestamp = entry.timestamp
      }
    }

    if (lruKey) {
      this.cache.delete(lruKey)
      this.evictions++
    }
  }
}

/**
 * Generate deterministic cache key from object
 */
export const generateCacheKey = (data: unknown): string => {
  // Sort object keys recursively for deterministic serialization
  const sortedData = JSON.stringify(data, (_, value: unknown) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const obj = value as Record<string, unknown>
      return Object.keys(obj)
        .sort()
        .reduce<Record<string, unknown>>((sorted, key) => {
          sorted[key] = obj[key]
          return sorted
        }, {})
    }
    return value
  })

  // Generate SHA-256 hash for efficient key
  return crypto.createHash("sha256").update(sortedData).digest("hex")
}

// Global token count cache instance
export const tokenCountCache = new TokenCache<{
  input: number
  output: number
}>({
  maxSize: 1000,
  ttlMs: 1000 * 60 * 60, // 1 hour
})

// Periodic cleanup interval (every 5 minutes)
setInterval(
  () => {
    const cleaned = tokenCountCache.cleanup()
    if (cleaned > 0) {
      console.debug(`Cleaned ${cleaned} expired cache entries`)
    }
  },
  1000 * 60 * 5,
)
