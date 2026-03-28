/**
 * Create Responses Service
 * PR #195: Add Codex CLI support (@albanx)
 *
 * This service handles the /v1/responses endpoint for OpenAI Codex CLI compatibility.
 * The Codex CLI requires this endpoint to function properly.
 *
 * Docs:
 * - https://developers.openai.com/codex/config-advanced
 * - https://github.com/openai/codex/discussions/7782
 */

import consola from "consola"
import { events } from "fetch-event-stream"

import { copilotBaseUrl, copilotHeaders } from "~/lib/api-config"
import { HTTPError } from "~/lib/error"
import { state } from "~/lib/state"

export interface ResponsesPayload {
  model: string
  input: string | Array<ResponseInputItem>
  instructions?: string
  max_output_tokens?: number
  temperature?: number
  top_p?: number
  stream?: boolean
  tools?: Array<ResponseTool>
  tool_choice?:
    | "auto"
    | "none"
    | "required"
    | { type: "function"; name: string }
  reasoning?: {
    effort?: "low" | "medium" | "high"
  }
  truncation?: "auto" | "disabled"
}

export interface ResponseInputItem {
  type: "message" | "item_reference"
  role?: "user" | "assistant" | "system"
  content?: string | Array<{ type: "input_text"; text: string }>
  id?: string
}

export interface ResponseTool {
  type: "function"
  name: string
  description?: string
  parameters?: Record<string, unknown>
}

export interface ResponseOutput {
  id: string
  object: "response"
  created_at: number
  model: string
  output: Array<ResponseOutputItem>
  usage?: {
    input_tokens: number
    output_tokens: number
    total_tokens: number
  }
  status: "completed" | "failed" | "cancelled" | "incomplete"
}

export interface ResponseOutputItem {
  type: "message"
  id: string
  role: "assistant"
  content: Array<{ type: "output_text"; text: string }>
}

export const createResponse = async (payload: ResponsesPayload) => {
  if (!state.copilotToken) throw new Error("Copilot token not found")

  const headers: Record<string, string> = {
    ...copilotHeaders(state, false),
    "X-Initiator": "agent",
  }

  // Copilot uses /responses endpoint
  const response = await fetch(`${copilotBaseUrl(state)}/responses`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    consola.error("Failed to create response", response)
    throw new HTTPError("Failed to create response", response)
  }

  if (payload.stream) {
    return events(response)
  }

  return (await response.json()) as ResponseOutput
}
