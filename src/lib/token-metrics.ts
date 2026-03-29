import consola from "consola"

interface TokenUsageEntry {
  timestamp: number
  inputTokens: number
  outputTokens: number
  modelId: string
}

interface ModelUsageStats {
  totalTokens: number
  requestCount: number
  avgTokensPerRequest: number
}

/**
 * Token Metrics Tracker
 */
export class TokenMetrics {
  private usageHistory: Array<TokenUsageEntry> = []
  private modelUsage: Map<string, ModelUsageStats> = new Map()
  private totalRequests = 0
  private logInterval = 100 // Log every N requests

  /**
   * Record token usage
   */
  record(inputTokens: number, outputTokens: number, modelId: string): void {
    const entry: TokenUsageEntry = {
      timestamp: Date.now(),
      inputTokens,
      outputTokens,
      modelId,
    }

    this.usageHistory.push(entry)
    this.totalRequests++

    // Update model-specific stats
    const totalTokens = inputTokens + outputTokens
    const existing = this.modelUsage.get(modelId)

    if (existing) {
      existing.totalTokens += totalTokens
      existing.requestCount++
      existing.avgTokensPerRequest =
        existing.totalTokens / existing.requestCount
    } else {
      this.modelUsage.set(modelId, {
        totalTokens,
        requestCount: 1,
        avgTokensPerRequest: totalTokens,
      })
    }

    // Periodic logging
    if (this.totalRequests % this.logInterval === 0) {
      this.logStats()
    }
  }

  /**
   * Get overall statistics
   */
  getStats() {
    const totalInput = this.usageHistory.reduce(
      (sum, entry) => sum + entry.inputTokens,
      0,
    )
    const totalOutput = this.usageHistory.reduce(
      (sum, entry) => sum + entry.outputTokens,
      0,
    )
    const totalTokens = totalInput + totalOutput

    return {
      totalRequests: this.totalRequests,
      totalTokens,
      totalInput,
      totalOutput,
      avgTokensPerRequest:
        this.totalRequests > 0 ? totalTokens / this.totalRequests : 0,
      avgInputPerRequest:
        this.totalRequests > 0 ? totalInput / this.totalRequests : 0,
      avgOutputPerRequest:
        this.totalRequests > 0 ? totalOutput / this.totalRequests : 0,
    }
  }

  /**
   * Get model-specific usage statistics
   */
  getModelStats(): Record<string, ModelUsageStats> {
    return Object.fromEntries(this.modelUsage)
  }

  /**
   * Get usage statistics for a specific model
   */
  getModelUsage(modelId: string): ModelUsageStats | undefined {
    return this.modelUsage.get(modelId)
  }

  /**
   * Get recent usage history
   */
  getRecentHistory(limit = 100): Array<TokenUsageEntry> {
    return this.usageHistory.slice(-limit)
  }

  /**
   * Get usage within time window
   */
  getUsageInWindow(startTime: number, endTime: number): Array<TokenUsageEntry> {
    return this.usageHistory.filter(
      (entry) => entry.timestamp >= startTime && entry.timestamp <= endTime,
    )
  }

  /**
   * Reset all metrics
   */
  reset(): void {
    this.usageHistory = []
    this.modelUsage.clear()
    this.totalRequests = 0
  }

  /**
   * Log current statistics
   */
  private logStats(): void {
    const stats = this.getStats()
    consola.info("Token Usage Stats:", {
      requests: stats.totalRequests,
      totalTokens: stats.totalTokens,
      avgPerRequest: Math.round(stats.avgTokensPerRequest),
    })
  }

  /**
   * Set log interval
   */
  setLogInterval(interval: number): void {
    this.logInterval = interval
  }

  /**
   * Export metrics data
   */
  export(): {
    stats: {
      totalRequests: number
      totalTokens: number
      totalInput: number
      totalOutput: number
      avgTokensPerRequest: number
      avgInputPerRequest: number
      avgOutputPerRequest: number
    }
    modelStats: Record<string, ModelUsageStats>
    recentHistory: Array<TokenUsageEntry>
  } {
    return {
      stats: this.getStats(),
      modelStats: this.getModelStats(),
      recentHistory: this.getRecentHistory(50),
    }
  }
}

// Global metrics instance
export const tokenMetrics = new TokenMetrics()
