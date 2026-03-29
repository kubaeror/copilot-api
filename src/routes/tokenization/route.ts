/**
 * Tokenization Endpoints
 *
 * Provides utility endpoints for tokenization operations
 */

import { Hono } from "hono"

import type {
  ChatCompletionsPayload,
  Message,
} from "~/services/copilot/create-chat-completions"

import { state } from "~/lib/state"
import { batchEncode, compareEncodings, getTokenCount } from "~/lib/tokenizer"
import {
  TokenBudgetManager,
  truncateToTokenLimit,
  type TruncationStrategy,
} from "~/lib/tokenizer-utils"

export const tokenizationRoute = new Hono()

/**
 * POST /v1/tokenize - Count tokens for text or messages
 */
tokenizationRoute.post("/tokenize", async (c) => {
  try {
    const body = await c.req.json<{
      text?: string
      messages?: Array<Message>
      model?: string
    }>()

    const modelId = body.model || "gpt-4"
    const selectedModel = state.models?.data.find((m) => m.id === modelId)

    if (!selectedModel) {
      return c.json({ error: "Model not found" }, 400)
    }

    if (body.text) {
      // Simple text tokenization
      const encoder = await import("gpt-tokenizer/encoding/o200k_base")
      const tokens = encoder.encode(body.text).length

      return c.json({
        tokens,
        model: modelId,
      })
    } else if (body.messages) {
      // Full message tokenization
      const payload: ChatCompletionsPayload = {
        model: modelId,
        messages: body.messages,
      }

      const tokenCount = await getTokenCount(payload, selectedModel)

      return c.json({
        inputTokens: tokenCount.input,
        outputTokens: tokenCount.output,
        totalTokens: tokenCount.input + tokenCount.output,
        model: modelId,
      })
    } else {
      return c.json({ error: "Provide either 'text' or 'messages'" }, 400)
    }
  } catch (error) {
    console.error("Tokenization error:", error)
    return c.json({ error: "Tokenization failed" }, 500)
  }
})

/**
 * POST /v1/truncate - Truncate text to token limit
 */
tokenizationRoute.post("/truncate", async (c) => {
  try {
    const body = await c.req.json<{
      text: string
      maxTokens: number
      strategy?: TruncationStrategy
      model?: string
    }>()

    const modelId = body.model || "gpt-4"
    const selectedModel = state.models?.data.find((m) => m.id === modelId)

    if (!selectedModel) {
      return c.json({ error: "Model not found" }, 400)
    }

    const encoder = await import("gpt-tokenizer/encoding/o200k_base")
    const originalTokens = encoder.encode(body.text).length
    const truncated = truncateToTokenLimit({
      text: body.text,
      maxTokens: body.maxTokens,
      encoder,
      strategy: body.strategy || "end",
    })
    const truncatedTokens = encoder.encode(truncated).length

    return c.json({
      original: body.text,
      truncated,
      originalTokens,
      truncatedTokens,
      strategy: body.strategy || "end",
      model: modelId,
    })
  } catch (error) {
    console.error("Truncation error:", error)
    return c.json({ error: "Truncation failed" }, 500)
  }
})

/**
 * POST /v1/tokenize/batch - Batch tokenization
 */
tokenizationRoute.post("/tokenize/batch", async (c) => {
  try {
    const body = await c.req.json<{
      texts: Array<string>
      model?: string
    }>()

    if (!Array.isArray(body.texts)) {
      return c.json({ error: "texts must be an array" }, 400)
    }

    const encoder = await import("gpt-tokenizer/encoding/o200k_base")
    const results = await batchEncode(body.texts, encoder)

    return c.json({
      results,
      model: body.model || "gpt-4",
      totalTokens: results.reduce((sum, r) => sum + r.tokens, 0),
    })
  } catch (error) {
    console.error("Batch tokenization error:", error)
    return c.json({ error: "Batch tokenization failed" }, 500)
  }
})

/**
 * POST /v1/token-budget - Check if payload fits in token budget
 */
tokenizationRoute.post("/token-budget", async (c) => {
  try {
    const body = await c.req.json<{
      messages: Array<Message>
      maxTokens: number
      model?: string
    }>()

    const modelId = body.model || "gpt-4"
    const selectedModel = state.models?.data.find((m) => m.id === modelId)

    if (!selectedModel) {
      return c.json({ error: "Model not found" }, 400)
    }

    const payload: ChatCompletionsPayload = {
      model: modelId,
      messages: body.messages,
    }

    const tokenCount = await getTokenCount(payload, selectedModel)
    const totalTokens = tokenCount.input + tokenCount.output
    const fits = totalTokens <= body.maxTokens

    const budgetManager = new TokenBudgetManager(body.maxTokens)
    budgetManager.reserve("messages", totalTokens)

    return c.json({
      fits,
      totalTokens,
      maxTokens: body.maxTokens,
      remaining: body.maxTokens - totalTokens,
      breakdown: {
        input: tokenCount.input,
        output: tokenCount.output,
      },
      budget: budgetManager.getReport(),
    })
  } catch (error) {
    console.error("Token budget check error:", error)
    return c.json({ error: "Token budget check failed" }, 500)
  }
})

/**
 * POST /v1/compare-encodings - Compare token counts across encoders
 */
tokenizationRoute.post("/compare-encodings", async (c) => {
  try {
    const body = await c.req.json<{
      text: string
      encodings?: Array<string>
    }>()

    const encodings = body.encodings || [
      "o200k_base",
      "cl100k_base",
      "p50k_base",
    ]

    const results = await compareEncodings(body.text, encodings)

    return c.json({
      text: body.text.slice(0, 100), // Show first 100 chars
      encodings: results,
    })
  } catch (error) {
    console.error("Encoding comparison error:", error)
    return c.json({ error: "Encoding comparison failed" }, 500)
  }
})
