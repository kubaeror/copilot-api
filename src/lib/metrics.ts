/**
 * Prometheus Metrics
 * PR #132: Add Prometheus support (@luisbrandao)
 *
 * Provides a simple metrics collection system for Grafana monitoring.
 * Tracks request counts, latencies, and token usage.
 */

interface RequestMetric {
  endpoint: string
  method: string
  status: number
  model?: string
  latencyMs: number
  inputTokens?: number
  outputTokens?: number
  timestamp: number
}

class MetricsCollector {
  private requests: Array<RequestMetric> = []
  private readonly maxHistorySize = 10000

  recordRequest(metric: RequestMetric): void {
    this.requests.push(metric)
    // Trim old entries if we exceed max size
    if (this.requests.length > this.maxHistorySize) {
      this.requests = this.requests.slice(-this.maxHistorySize)
    }
  }

  getPrometheusMetrics(): string {
    const lines: Array<string> = []

    // Request count by endpoint and status
    const requestCounts = new Map<string, number>()
    const latencySums = new Map<string, number>()
    const latencyCounts = new Map<string, number>()
    const tokenInputSums = new Map<string, number>()
    const tokenOutputSums = new Map<string, number>()

    for (const req of this.requests) {
      const key = `endpoint="${req.endpoint}",method="${req.method}",status="${req.status}"`
      requestCounts.set(key, (requestCounts.get(key) ?? 0) + 1)
      latencySums.set(key, (latencySums.get(key) ?? 0) + req.latencyMs)
      latencyCounts.set(key, (latencyCounts.get(key) ?? 0) + 1)

      if (req.model) {
        const modelKey = `model="${req.model}"`
        if (req.inputTokens) {
          tokenInputSums.set(
            modelKey,
            (tokenInputSums.get(modelKey) ?? 0) + req.inputTokens,
          )
        }
        if (req.outputTokens) {
          tokenOutputSums.set(
            modelKey,
            (tokenOutputSums.get(modelKey) ?? 0) + req.outputTokens,
          )
        }
      }
    }

    // Output metrics in Prometheus format
    lines.push(
      "# HELP copilot_api_requests_total Total number of API requests",
      "# TYPE copilot_api_requests_total counter",
    )
    for (const [key, count] of requestCounts) {
      lines.push(`copilot_api_requests_total{${key}} ${count}`)
    }

    lines.push(
      "",
      "# HELP copilot_api_request_latency_ms_sum Sum of request latencies in milliseconds",
      "# TYPE copilot_api_request_latency_ms_sum counter",
    )
    for (const [key, sum] of latencySums) {
      lines.push(`copilot_api_request_latency_ms_sum{${key}} ${sum}`)
    }

    lines.push(
      "",
      "# HELP copilot_api_request_latency_ms_count Count of requests for latency calculation",
      "# TYPE copilot_api_request_latency_ms_count counter",
    )
    for (const [key, count] of latencyCounts) {
      lines.push(`copilot_api_request_latency_ms_count{${key}} ${count}`)
    }

    lines.push(
      "",
      "# HELP copilot_api_tokens_input_total Total input tokens by model",
      "# TYPE copilot_api_tokens_input_total counter",
    )
    for (const [key, sum] of tokenInputSums) {
      lines.push(`copilot_api_tokens_input_total{${key}} ${sum}`)
    }

    lines.push(
      "",
      "# HELP copilot_api_tokens_output_total Total output tokens by model",
      "# TYPE copilot_api_tokens_output_total counter",
    )
    for (const [key, sum] of tokenOutputSums) {
      lines.push(`copilot_api_tokens_output_total{${key}} ${sum}`)
    }

    return lines.join("\n")
  }

  getStats(): {
    totalRequests: number
    successRate: number
    avgLatencyMs: number
  } {
    if (this.requests.length === 0) {
      return { totalRequests: 0, successRate: 0, avgLatencyMs: 0 }
    }

    const successful = this.requests.filter((r) => r.status < 400).length
    const totalLatency = this.requests.reduce((sum, r) => sum + r.latencyMs, 0)

    return {
      totalRequests: this.requests.length,
      successRate: successful / this.requests.length,
      avgLatencyMs: totalLatency / this.requests.length,
    }
  }
}

export const metrics = new MetricsCollector()
