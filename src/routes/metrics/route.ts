/**
 * Prometheus Metrics Route
 * PR #132: Add Prometheus support (@luisbrandao)
 *
 * Provides a /metrics endpoint for Grafana monitoring.
 */

import { Hono } from "hono"

import { metrics } from "~/lib/metrics"

export const metricsRoute = new Hono()

metricsRoute.get("/", (c) => {
  c.header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
  return c.text(metrics.getPrometheusMetrics())
})
