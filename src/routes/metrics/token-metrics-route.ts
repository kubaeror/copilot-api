/**
 * Token Metrics Route
 *
 * Provides endpoints for token usage statistics and cache management
 */

import { Hono } from "hono"

import {
  getCacheStats,
  getTokenMetrics,
  clearTokenCache,
} from "~/lib/tokenizer"

export const tokenMetricsRoute = new Hono()

// GET /metrics/tokens - Get token usage statistics
tokenMetricsRoute.get("/tokens", (c) => {
  const metrics = getTokenMetrics()
  const cacheStats = getCacheStats()

  interface TokenMetricsResponse {
    tokenUsage: unknown
    modelUsage: unknown
    recentHistory: unknown
    cache: unknown
  }

  const response: TokenMetricsResponse = {
    tokenUsage: metrics.stats,
    modelUsage: metrics.modelStats,
    recentHistory: metrics.recentHistory,
    cache: cacheStats,
  }

  return c.json(response)
})

// GET /metrics/cache - Get cache statistics only
tokenMetricsRoute.get("/cache", (c) => {
  const stats = getCacheStats()
  return c.json(stats)
})

// DELETE /metrics/cache - Clear token cache
tokenMetricsRoute.delete("/cache", (c) => {
  clearTokenCache()
  return c.json({ success: true, message: "Cache cleared" })
})
