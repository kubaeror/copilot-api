import { beforeEach, describe, expect, test } from "bun:test"

import type { Message } from "~/services/copilot/create-chat-completions"

import {
  TokenBudgetManager,
  createSlidingWindow,
  estimateTokens,
  truncateToTokenLimit,
} from "~/lib/tokenizer-utils"

// Mock encoder for testing
const mockEncoder = {
  encode: (text: string) => {
    // Simple mock: 1 token per 4 characters
    return Array.from({ length: Math.ceil(text.length / 4) }, (_, i) => i)
  },
}

describe("TokenBudgetManager", () => {
  let budgetManager: TokenBudgetManager

  beforeEach(() => {
    budgetManager = new TokenBudgetManager(100)
  })

  test("should reserve tokens successfully", () => {
    const success = budgetManager.reserve("test", 50)
    expect(success).toBe(true)
    expect(budgetManager.getUsed()).toBe(50)
    expect(budgetManager.available()).toBe(50)
  })

  test("should not reserve when exceeding budget", () => {
    budgetManager.reserve("test1", 60)
    const success = budgetManager.reserve("test2", 50)
    expect(success).toBe(false)
    expect(budgetManager.getUsed()).toBe(60)
  })

  test("should release reserved tokens", () => {
    budgetManager.reserve("test", 50)
    const released = budgetManager.release("test")
    expect(released).toBe(50)
    expect(budgetManager.getUsed()).toBe(0)
    expect(budgetManager.available()).toBe(100)
  })

  test("should check if tokens fit", () => {
    expect(budgetManager.canFit(50)).toBe(true)
    budgetManager.reserve("test", 60)
    expect(budgetManager.canFit(50)).toBe(false)
    expect(budgetManager.canFit(40)).toBe(true)
  })

  test("should provide detailed report", () => {
    budgetManager.reserve("messages", 40)
    budgetManager.reserve("tools", 20)
    const report = budgetManager.getReport()

    expect(report.total).toBe(100)
    expect(report.used).toBe(60)
    expect(report.available).toBe(40)
    expect(report.reservations.messages).toBe(40)
    expect(report.reservations.tools).toBe(20)
  })

  test("should reset budget", () => {
    budgetManager.reserve("test", 50)
    budgetManager.reset()
    expect(budgetManager.getUsed()).toBe(0)
    expect(budgetManager.available()).toBe(100)
  })
})

describe("truncateToTokenLimit", () => {
  test("should not truncate if within limit", () => {
    const text = "Hello world"
    const result = truncateToTokenLimit({
      text,
      maxTokens: 100,
      encoder: mockEncoder,
    })
    expect(result).toBe(text)
  })

  test("should truncate from end", () => {
    const text = "A".repeat(100)
    const result = truncateToTokenLimit({
      text,
      maxTokens: 10,
      encoder: mockEncoder,
      strategy: "end",
    })
    expect(result.endsWith("...")).toBe(true)
    const tokens = mockEncoder.encode(result)
    expect(tokens.length).toBeLessThanOrEqual(10)
  })

  test("should truncate from start", () => {
    const text = "A".repeat(100)
    const result = truncateToTokenLimit({
      text,
      maxTokens: 10,
      encoder: mockEncoder,
      strategy: "start",
    })
    expect(result.startsWith("...")).toBe(true)
  })

  test("should truncate from middle", () => {
    const text = "A".repeat(100)
    const result = truncateToTokenLimit({
      text,
      maxTokens: 10,
      encoder: mockEncoder,
      strategy: "middle",
    })
    expect(result.includes("...")).toBe(true)
  })
})

const createMessages = (count: number): Array<Message> => {
  return Array.from({ length: count }, (_, i) => {
    let role: "system" | "user" | "assistant"
    if (i === 0) {
      role = "system"
    } else if (i % 2 === 0) {
      role = "user"
    } else {
      role = "assistant"
    }
    return {
      role,
      content: `Message ${i} with some content`,
    }
  }) as Array<Message>
}

describe("createSlidingWindow", () => {
  test("should preserve system messages", () => {
    const messages = createMessages(5)
    const result = createSlidingWindow(messages, 100, mockEncoder)

    const systemMessages = result.filter((m) => m.role === "system")
    expect(systemMessages.length).toBeGreaterThan(0)
  })

  test("should include recent messages first", () => {
    const messages = createMessages(10)
    const result = createSlidingWindow(messages, 50, mockEncoder)

    expect(result.length).toBeLessThan(messages.length)
    expect(result.length).toBeGreaterThan(0)
  })

  test("should return empty for empty input", () => {
    const result = createSlidingWindow([], 100, mockEncoder)
    expect(result).toEqual([])
  })

  test("should maintain chronological order", () => {
    const messages = createMessages(5)
    const result = createSlidingWindow(messages, 200, mockEncoder)

    // System message should be first
    expect(result[0].role).toBe("system")
  })
})

describe("estimateTokens", () => {
  test("should estimate tokens from character count", () => {
    const text = "A".repeat(40) // 40 chars
    const estimate = estimateTokens(text)
    expect(estimate).toBe(10) // 40/4 = 10 tokens
  })

  test("should handle empty string", () => {
    const estimate = estimateTokens("")
    expect(estimate).toBe(0)
  })

  test("should round up", () => {
    const text = "A".repeat(41) // 41 chars
    const estimate = estimateTokens(text)
    expect(estimate).toBe(11) // ceil(41/4) = 11
  })
})
