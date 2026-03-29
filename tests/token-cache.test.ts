import { beforeEach, describe, expect, test } from "bun:test"

import { TokenCache, generateCacheKey } from "~/lib/token-cache"

describe("TokenCache", () => {
  let cache: TokenCache<number>

  beforeEach(() => {
    cache = new TokenCache<number>({ maxSize: 3, ttlMs: 1000 })
  })

  test("should store and retrieve values", () => {
    cache.set("key1", 100)
    expect(cache.get("key1")).toBe(100)
  })

  test("should return undefined for missing keys", () => {
    expect(cache.get("nonexistent")).toBeUndefined()
  })

  test("should respect TTL expiration", async () => {
    cache = new TokenCache<number>({ maxSize: 10, ttlMs: 100 })
    cache.set("key1", 100)
    expect(cache.get("key1")).toBe(100)

    // Wait for expiration
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(cache.get("key1")).toBeUndefined()
  })

  test("should evict LRU entry when exceeding maxSize", () => {
    cache.set("key1", 100)
    cache.set("key2", 200)
    cache.set("key3", 300)

    // Access key1 to make it more recently used
    cache.get("key1")

    // Add key4, should evict key2 (least recently used)
    cache.set("key4", 400)

    expect(cache.get("key1")).toBe(100)
    expect(cache.get("key2")).toBeUndefined()
    expect(cache.get("key3")).toBe(300)
    expect(cache.get("key4")).toBe(400)
  })

  test("should track hits and misses", () => {
    cache.set("key1", 100)

    cache.get("key1") // hit
    cache.get("key1") // hit
    cache.get("key2") // miss
    cache.get("key3") // miss

    const stats = cache.getStats()
    expect(stats.hits).toBe(2)
    expect(stats.misses).toBe(2)
    expect(stats.hitRate).toBe(0.5)
  })

  test("should track evictions", () => {
    cache.set("key1", 100)
    cache.set("key2", 200)
    cache.set("key3", 300)
    cache.set("key4", 400) // Should trigger eviction

    const stats = cache.getStats()
    expect(stats.evictions).toBe(1)
    expect(stats.size).toBe(3)
  })

  test("should check if key exists", () => {
    cache.set("key1", 100)
    expect(cache.has("key1")).toBe(true)
    expect(cache.has("key2")).toBe(false)
  })

  test("should delete entries", () => {
    cache.set("key1", 100)
    expect(cache.delete("key1")).toBe(true)
    expect(cache.get("key1")).toBeUndefined()
    expect(cache.delete("key1")).toBe(false)
  })

  test("should clear all entries", () => {
    cache.set("key1", 100)
    cache.set("key2", 200)

    cache.clear()

    expect(cache.size).toBe(0)
    expect(cache.get("key1")).toBeUndefined()
    expect(cache.get("key2")).toBeUndefined()

    const stats = cache.getStats()
    expect(stats.hits).toBe(0)
    expect(stats.misses).toBe(0)
  })

  test("should cleanup expired entries", async () => {
    cache = new TokenCache<number>({ maxSize: 10, ttlMs: 100 })
    cache.set("key1", 100)
    cache.set("key2", 200)

    await new Promise((resolve) => setTimeout(resolve, 150))

    const cleaned = cache.cleanup()
    expect(cleaned).toBe(2)
    expect(cache.size).toBe(0)
  })

  test("should report cache size", () => {
    expect(cache.size).toBe(0)
    cache.set("key1", 100)
    expect(cache.size).toBe(1)
    cache.set("key2", 200)
    expect(cache.size).toBe(2)
  })
})

describe("generateCacheKey", () => {
  test("should generate deterministic keys", () => {
    const data1 = { a: 1, b: 2, c: 3 }
    const data2 = { c: 3, a: 1, b: 2 } // Different order

    const key1 = generateCacheKey(data1)
    const key2 = generateCacheKey(data2)

    expect(key1).toBe(key2)
  })

  test("should generate different keys for different data", () => {
    const data1 = { a: 1, b: 2 }
    const data2 = { a: 1, b: 3 }

    const key1 = generateCacheKey(data1)
    const key2 = generateCacheKey(data2)

    expect(key1).not.toBe(key2)
  })

  test("should handle nested objects", () => {
    const data1 = { a: 1, b: { c: 2, d: 3 } }
    const data2 = { b: { d: 3, c: 2 }, a: 1 }

    const key1 = generateCacheKey(data1)
    const key2 = generateCacheKey(data2)

    expect(key1).toBe(key2)
  })

  test("should handle arrays", () => {
    const data1 = { a: [1, 2, 3] }
    const data2 = { a: [1, 2, 3] }
    const data3 = { a: [3, 2, 1] }

    const key1 = generateCacheKey(data1)
    const key2 = generateCacheKey(data2)
    const key3 = generateCacheKey(data3)

    expect(key1).toBe(key2)
    expect(key1).not.toBe(key3)
  })

  test("should generate hex string keys", () => {
    const data = { test: "value" }
    const key = generateCacheKey(data)

    expect(typeof key).toBe("string")
    expect(key).toMatch(/^[0-9a-f]{64}$/) // SHA-256 produces 64 hex chars
  })
})
