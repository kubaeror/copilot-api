/**
 * API Key Authentication Middleware
 * PR #144: Support specifying multiple API keys (@ZiuChen)
 *
 * This middleware provides API key authentication for securing proxy endpoints.
 * It supports both OpenAI (Authorization: Bearer <token>) and Anthropic (x-api-key: <token>) formats.
 */

import type { Context, Next } from "hono"

import { state } from "./state"

/**
 * Extracts the API key from the request headers.
 * Supports both OpenAI Bearer token and Anthropic x-api-key formats.
 */
function extractApiKey(c: Context): string | undefined {
  // Try OpenAI format: Authorization: Bearer <token>
  const authHeader = c.req.header("Authorization")
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7)
  }

  // Try Anthropic format: x-api-key: <token>
  const xApiKey = c.req.header("x-api-key")
  if (xApiKey) {
    return xApiKey
  }

  return undefined
}

/**
 * Middleware that validates API key authentication.
 * If no API keys are configured, all requests are allowed.
 * If API keys are configured, requests must provide a valid key.
 */
export async function apiKeyAuth(
  c: Context,
  next: Next,
): Promise<Response | undefined> {
  // If no API keys are configured, allow all requests
  if (!state.apiKeys || state.apiKeys.length === 0) {
    await next()
    return
  }

  const providedKey = extractApiKey(c)

  // No key provided
  if (!providedKey) {
    return c.json(
      {
        error: {
          message:
            "API key required. Provide via 'Authorization: Bearer <key>' or 'x-api-key: <key>' header.",
          type: "authentication_error",
        },
      },
      401,
    )
  }

  // Invalid key
  if (!state.apiKeys.includes(providedKey)) {
    return c.json(
      {
        error: {
          message: "Invalid API key",
          type: "authentication_error",
        },
      },
      401,
    )
  }

  // Valid key, proceed
  await next()
  return
}
