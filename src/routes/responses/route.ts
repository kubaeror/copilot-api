/**
 * Responses API Route
 * PR #195: Add Codex CLI support (@albanx)
 *
 * This endpoint provides /v1/responses compatibility for OpenAI Codex CLI.
 */

import { Hono } from "hono"

import { handleResponse } from "./handler"

export const responsesRoute = new Hono()

responsesRoute.post("/", handleResponse)
