/**
 * Responses API Handler
 * PR #195: Add Codex CLI support (@albanx)
 *
 * Handles the /v1/responses endpoint for OpenAI Codex CLI compatibility.
 */

import type { Context } from "hono"

import consola from "consola"
import { streamSSE, type SSEMessage } from "hono/streaming"

import { metrics } from "~/lib/metrics"
import { checkRateLimit } from "~/lib/rate-limit"
import { state } from "~/lib/state"
import {
  createResponse,
  type ResponseOutput,
  type ResponsesPayload,
} from "~/services/copilot/create-response"

export async function handleResponse(c: Context) {
  const startTime = Date.now()
  await checkRateLimit(state)

  const payload = await c.req.json<ResponsesPayload>()
  consola.debug("Responses API payload:", JSON.stringify(payload).slice(-400))

  const response = await createResponse(payload)

  if (isNonStreaming(response)) {
    consola.debug("Non-streaming response:", JSON.stringify(response))
    const latency = Date.now() - startTime
    metrics.recordRequest({
      endpoint: "/v1/responses",
      method: "POST",
      status: 200,
      model: payload.model,
      latencyMs: latency,
      timestamp: Date.now(),
    })
    return c.json(response)
  }

  consola.debug("Streaming response")
  return streamSSE(c, async (stream) => {
    for await (const chunk of response) {
      consola.debug("Streaming chunk:", JSON.stringify(chunk))
      await stream.writeSSE(chunk as SSEMessage)
    }
    const latency = Date.now() - startTime
    metrics.recordRequest({
      endpoint: "/v1/responses",
      method: "POST",
      status: 200,
      model: payload.model,
      latencyMs: latency,
      timestamp: Date.now(),
    })
  })
}

const isNonStreaming = (
  response: Awaited<ReturnType<typeof createResponse>>,
): response is ResponseOutput => Object.hasOwn(response, "output")
