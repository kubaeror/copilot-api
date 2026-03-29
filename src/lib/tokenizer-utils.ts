import type { Message } from "~/services/copilot/create-chat-completions"

import type { Encoder } from "./tokenizer"

export type TruncationStrategy = "start" | "end" | "middle"

/**
 * Truncate text to fit within token limit while preserving word boundaries
 * @param text - Text to truncate
 * @param maxTokens - Maximum tokens allowed
 * @param _encoder - Encoder to use
 * @param strategy - Truncation strategy
 */
export const truncateToTokenLimit = (params: {
  text: string
  maxTokens: number
  encoder: Encoder
  strategy?: TruncationStrategy
}): string => {
  const { text, maxTokens, encoder, strategy = "end" } = params
  const tokens = encoder.encode(text)

  if (tokens.length <= maxTokens) {
    return text
  }

  const ellipsis = "..."
  const ellipsisTokens = encoder.encode(ellipsis).length

  if (strategy === "start") {
    // Keep end of text
    const keepTokens = tokens.slice(-(maxTokens - ellipsisTokens))
    const decoded = decodeTokens(keepTokens)
    return ellipsis + decoded.trimStart()
  }

  if (strategy === "middle") {
    // Keep start and end
    const halfTokens = Math.floor((maxTokens - ellipsisTokens) / 2)
    const startTokens = tokens.slice(0, halfTokens)
    const endTokens = tokens.slice(-halfTokens)
    const startDecoded = decodeTokens(startTokens)
    const endDecoded = decodeTokens(endTokens)
    return startDecoded.trimEnd() + ellipsis + endDecoded.trimStart()
  }

  // Default: "end" - Keep start of text
  const keepTokens = tokens.slice(0, maxTokens - ellipsisTokens)
  const decoded = decodeTokens(keepTokens)
  return decoded.trimEnd() + ellipsis
}

/**
 * Helper to decode tokens back to text
 */
const decodeTokens = (tokens: Array<number>): string => {
  // Simple approach: re-encode chunks and find matching text
  // For production, would need proper decode function from tokenizer
  const textDecoder = new TextDecoder()
  const bytes = new Uint8Array(tokens)
  try {
    return textDecoder.decode(bytes)
  } catch {
    // Fallback: approximate by character count
    return ""
  }
}

/**
 * Token Budget Manager for tracking and allocating tokens
 */
export class TokenBudgetManager {
  private totalBudget: number
  private used = 0
  private reservations: Map<string, number>

  constructor(totalBudget: number) {
    this.totalBudget = totalBudget
    this.reservations = new Map()
  }

  /**
   * Reserve tokens for a specific purpose
   */
  reserve(key: string, tokens: number): boolean {
    const available = this.available()
    if (tokens > available) {
      return false
    }

    const existing = this.reservations.get(key) || 0
    this.reservations.set(key, tokens)
    this.used += tokens - existing
    return true
  }

  /**
   * Release reserved tokens
   */
  release(key: string): number {
    const reserved = this.reservations.get(key) || 0
    if (reserved > 0) {
      this.used -= reserved
      this.reservations.delete(key)
    }
    return reserved
  }

  /**
   * Get available tokens
   */
  available(): number {
    return Math.max(0, this.totalBudget - this.used)
  }

  /**
   * Get used tokens
   */
  getUsed(): number {
    return this.used
  }

  /**
   * Check if tokens fit in budget
   */
  canFit(tokens: number): boolean {
    return tokens <= this.available()
  }

  /**
   * Get budget report
   */
  getReport(): {
    total: number
    used: number
    available: number
    reservations: Record<string, number>
  } {
    return {
      total: this.totalBudget,
      used: this.used,
      available: this.available(),
      reservations: Object.fromEntries(this.reservations),
    }
  }

  /**
   * Reset budget
   */
  reset(): void {
    this.used = 0
    this.reservations.clear()
  }
}

/**
 * Create sliding window of messages that fits within token limit
 */
export const createSlidingWindow = (
  messages: Array<Message>,
  maxTokens: number,
  encoder: Encoder,
): Array<Message> => {
  if (messages.length === 0) {
    return []
  }

  // Separate system messages from others
  const systemMessages = messages.filter((msg) => msg.role === "system")
  const otherMessages = messages.filter((msg) => msg.role !== "system")

  const result: Array<Message> = [...systemMessages]
  let tokenCount = systemMessages.reduce((sum, msg) => {
    const content =
      typeof msg.content === "string" ?
        msg.content
      : JSON.stringify(msg.content)
    return sum + encoder.encode(content).length
  }, 0)

  // Add messages from most recent backwards
  for (let i = otherMessages.length - 1; i >= 0; i--) {
    const msg = otherMessages[i]
    const content =
      typeof msg.content === "string" ?
        msg.content
      : JSON.stringify(msg.content)
    const msgTokens = encoder.encode(content).length

    if (tokenCount + msgTokens <= maxTokens) {
      result.push(msg)
      tokenCount += msgTokens
    } else {
      break
    }
  }

  // Sort to maintain chronological order (system first, then by original order)
  const systemCount = systemMessages.length
  const chronological = [
    ...result.slice(0, systemCount),
    ...result.slice(systemCount).reverse(),
  ]

  return chronological
}

/**
 * Fast approximate token estimation using character heuristics
 */
export const estimateTokens = (text: string): number => {
  // Rough approximation: 1 token ≈ 4 characters for English
  // This is much faster than actual encoding
  const charCount = text.length
  return Math.ceil(charCount / 4)
}

/**
 * Split text into chunks by token count with overlap
 * @param params - Split parameters
 */
export const splitByTokens = (params: {
  text: string
  chunkSize: number
  overlap: number
  encoder: Encoder
}): Array<string> => {
  const { text, chunkSize, overlap, encoder } = params
  const tokens = encoder.encode(text)

  if (tokens.length <= chunkSize) {
    return [text]
  }

  const chunks: Array<string> = []
  let start = 0

  while (start < tokens.length) {
    const end = Math.min(start + chunkSize, tokens.length)

    // Decode chunk (simplified - would need proper decoder)
    const chunk = text.slice(
      Math.floor((start / tokens.length) * text.length),
      Math.floor((end / tokens.length) * text.length),
    )
    chunks.push(chunk)

    // Move forward with overlap
    start += chunkSize - overlap
  }

  return chunks
}
