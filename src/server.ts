import { Hono } from "hono"
import { cors } from "hono/cors"
import { logger } from "hono/logger"

import { apiKeyAuth } from "./lib/api-key-auth"
import { completionRoutes } from "./routes/chat-completions/route"
import { embeddingRoutes } from "./routes/embeddings/route"
import { eventLoggingRoute } from "./routes/event-logging/route"
import { messageRoutes } from "./routes/messages/route"
import { metricsRoute } from "./routes/metrics/route"
import { tokenMetricsRoute } from "./routes/metrics/token-metrics-route"
import { modelRoutes } from "./routes/models/route"
import { responsesRoute } from "./routes/responses/route"
import { tokenRoute } from "./routes/token/route"
import { tokenizationRoute } from "./routes/tokenization/route"
import { usageRoute } from "./routes/usage/route"

export const server = new Hono()

server.use(logger())
server.use(cors())

// Root endpoint is public (no API key required)
server.get("/", (c) => c.text("Server running"))

// PR #132: Prometheus metrics endpoint (public, no auth) (@luisbrandao)
server.route("/metrics", metricsRoute)

// Token metrics endpoints (includes cache management)
server.route("/metrics", tokenMetricsRoute)

// PR #144: Apply API key auth to all API routes (@ZiuChen)
server.use("/chat/*", apiKeyAuth)
server.use("/models/*", apiKeyAuth)
server.use("/embeddings/*", apiKeyAuth)
server.use("/v1/*", apiKeyAuth)
server.use("/api/*", apiKeyAuth)

server.route("/chat/completions", completionRoutes)
server.route("/models", modelRoutes)
server.route("/embeddings", embeddingRoutes)
server.route("/usage", usageRoute)
server.route("/token", tokenRoute)

// Compatibility with tools that expect v1/ prefix
server.route("/v1/chat/completions", completionRoutes)
server.route("/v1/models", modelRoutes)
server.route("/v1/embeddings", embeddingRoutes)

// Tokenization utility endpoints
server.route("/v1", tokenizationRoute)

// Anthropic compatible endpoints
server.route("/v1/messages", messageRoutes)

// PR #165: Anthropic event logging endpoint (@Zevan770)
server.route("/api/event_logging", eventLoggingRoute)

// PR #195: Codex CLI responses endpoint (@albanx)
server.route("/v1/responses", responsesRoute)
