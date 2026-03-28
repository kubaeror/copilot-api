/**
 * Anthropic Event Logging Endpoint
 * PR #165: Add Anthropic event logging endpoint (@Zevan770)
 *
 * This endpoint returns 200 for /api/event_logging/batch to satisfy
 * Anthropic clients that expect this endpoint to exist.
 */

import { Hono } from "hono"

export const eventLoggingRoute = new Hono()

// Accept event logging batch requests and return 200
eventLoggingRoute.post("/batch", (c) => {
  return c.json({ status: "ok" }, 200)
})
