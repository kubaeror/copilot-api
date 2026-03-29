import type {
  ChatCompletionsPayload,
  ContentPart,
  Message,
  Tool,
  ToolCall,
} from "~/services/copilot/create-chat-completions"
import type { Model } from "~/services/copilot/get-models"

import { generateCacheKey, tokenCountCache } from "./token-cache"
import { tokenMetrics } from "./token-metrics"

// Encoder type mapping
const ENCODING_MAP = {
  o200k_base: () => import("gpt-tokenizer/encoding/o200k_base"),
  cl100k_base: () => import("gpt-tokenizer/encoding/cl100k_base"),
  p50k_base: () => import("gpt-tokenizer/encoding/p50k_base"),
  p50k_edit: () => import("gpt-tokenizer/encoding/p50k_edit"),
  r50k_base: () => import("gpt-tokenizer/encoding/r50k_base"),
} as const

type SupportedEncoding = keyof typeof ENCODING_MAP

// Define encoder interface
interface Encoder {
  encode: (text: string) => Array<number>
}

export type { Encoder }

/**
 * Custom Encoder Registry
 */
class EncoderRegistry {
  private customEncoders: Map<string, { encoder: Encoder; pattern: RegExp }> =
    new Map()

  /**
   * Register a custom encoder for specific model patterns
   */
  register(name: string, encoder: Encoder, modelPattern: RegExp): void {
    this.customEncoders.set(name, { encoder, pattern: modelPattern })
  }

  /**
   * Get custom encoder for a model ID
   */
  getForModel(modelId: string): Encoder | undefined {
    for (const { encoder, pattern } of this.customEncoders.values()) {
      if (pattern.test(modelId)) {
        return encoder
      }
    }
    return undefined
  }

  /**
   * Remove custom encoder
   */
  unregister(name: string): boolean {
    return this.customEncoders.delete(name)
  }

  /**
   * Clear all custom encoders
   */
  clear(): void {
    this.customEncoders.clear()
  }
}

const encoderRegistry = new EncoderRegistry()

/**
 * Register custom encoder
 */
export const registerCustomEncoder = (
  name: string,
  encoder: Encoder,
  modelPattern: RegExp,
): void => {
  encoderRegistry.register(name, encoder, modelPattern)
}

/**
 * Model to encoding mapping with patterns
 */
const MODEL_ENCODING_MAP: Array<{ pattern: RegExp; encoding: string }> = [
  { pattern: /^gpt-4o/, encoding: "o200k_base" },
  { pattern: /^gpt-4/, encoding: "cl100k_base" },
  { pattern: /^gpt-3\.5/, encoding: "cl100k_base" },
  { pattern: /^claude/, encoding: "cl100k_base" },
  { pattern: /^o1/, encoding: "o200k_base" },
  { pattern: /.*/, encoding: "o200k_base" }, // Default fallback
]

/**
 * Detect encoding from model name
 */
export const detectEncodingForModel = (modelId: string): string => {
  for (const { pattern, encoding } of MODEL_ENCODING_MAP) {
    if (pattern.test(modelId)) {
      return encoding
    }
  }
  return "o200k_base" // Ultimate fallback
}

// Cache loaded encoders to avoid repeated imports
const encodingCache = new Map<string, Encoder>()

/**
 * Batch encode multiple text strings in parallel
 */
export const batchEncode = (
  texts: Array<string>,
  encoder: Encoder,
): Promise<Array<{ text: string; tokens: number; success: boolean }>> => {
  return Promise.all(
    texts.map((text) => {
      try {
        const tokens = encoder.encode(text).length
        return Promise.resolve({ text, tokens, success: true })
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : String(error)
        console.error(`Failed to encode text: ${errorMessage}`)
        return Promise.resolve({ text, tokens: 0, success: false })
      }
    }),
  )
}

/**
 * Encoder pool for reusing encoder instances
 */
class EncoderPool {
  private pool: Map<string, { encoder: Encoder; lastUsed: number }>
  private readonly cleanupInterval: NodeJS.Timeout
  private cleanupTimeoutMs = 1000 * 60 * 10 // 10 minutes

  constructor() {
    this.pool = new Map()
    // Cleanup unused encoders periodically
    this.cleanupInterval = setInterval(
      () => {
        this.cleanup()
      },
      1000 * 60 * 5,
    ) // Check every 5 minutes
  }

  async get(encoding: string): Promise<Encoder> {
    const pooled = this.pool.get(encoding)

    if (pooled) {
      pooled.lastUsed = Date.now()
      return pooled.encoder
    }

    // Load encoder if not in pool
    const encoder = await getEncodeChatFunction(encoding)
    this.pool.set(encoding, {
      encoder,
      lastUsed: Date.now(),
    })

    return encoder
  }

  private cleanup(): void {
    const now = Date.now()
    for (const [encoding, pooled] of this.pool.entries()) {
      if (now - pooled.lastUsed > this.cleanupTimeoutMs) {
        this.pool.delete(encoding)
      }
    }
  }

  clear(): void {
    this.pool.clear()
  }

  destroy(): void {
    clearInterval(this.cleanupInterval)
    this.pool.clear()
  }

  get size(): number {
    return this.pool.size
  }
}

const encoderPool = new EncoderPool()

// Export encoder pool for external use if needed
export { encoderPool }

/**
 * Get cache statistics
 */
export const getCacheStats = () => tokenCountCache.getStats()

/**
 * Clear token count cache
 */
export const clearTokenCache = () => tokenCountCache.clear()

/**
 * Get token metrics
 */
export const getTokenMetrics = () => tokenMetrics.export()

/**
 * Compare token counts across different encoders
 */
export const compareEncodings = async (
  text: string,
  encodings: Array<string>,
): Promise<Record<string, number>> => {
  const results: Record<string, number> = {}

  await Promise.all(
    encodings.map(async (encoding) => {
      try {
        const encoder = await getEncodeChatFunction(encoding)
        results[encoding] = encoder.encode(text).length
      } catch (error) {
        console.error(`Failed to encode with ${encoding}:`, error)
        results[encoding] = -1
      }
    }),
  )

  return results
}

/**
 * Calculate tokens for tool calls
 */
const calculateToolCallsTokens = (
  toolCalls: Array<ToolCall>,
  encoder: Encoder,
  constants: ReturnType<typeof getModelConstants>,
): number => {
  let tokens = 0
  for (const toolCall of toolCalls) {
    tokens += constants.funcInit
    tokens += encoder.encode(JSON.stringify(toolCall)).length
  }
  tokens += constants.funcEnd
  return tokens
}

/**
 * Calculate tokens for content parts
 */
const calculateContentPartsTokens = (
  contentParts: Array<ContentPart>,
  encoder: Encoder,
): number => {
  let tokens = 0
  for (const part of contentParts) {
    if (part.type === "image_url") {
      tokens += encoder.encode(part.image_url.url).length + 85
    } else if (part.text) {
      tokens += encoder.encode(part.text).length
    }
  }
  return tokens
}

/**
 * Calculate tokens for a single message
 */
const calculateMessageTokens = (
  message: Message,
  encoder: Encoder,
  constants: ReturnType<typeof getModelConstants>,
): number => {
  const tokensPerMessage = 3
  const tokensPerName = 1
  let tokens = tokensPerMessage
  for (const [key, value] of Object.entries(message)) {
    if (typeof value === "string") {
      tokens += encoder.encode(value).length
    }
    if (key === "name") {
      tokens += tokensPerName
    }
    if (key === "tool_calls") {
      tokens += calculateToolCallsTokens(
        value as Array<ToolCall>,
        encoder,
        constants,
      )
    }
    if (key === "content" && Array.isArray(value)) {
      tokens += calculateContentPartsTokens(
        value as Array<ContentPart>,
        encoder,
      )
    }
  }
  return tokens
}

/**
 * Calculate tokens using custom algorithm
 */
const calculateTokens = (
  messages: Array<Message>,
  encoder: Encoder,
  constants: ReturnType<typeof getModelConstants>,
): number => {
  if (messages.length === 0) {
    return 0
  }
  let numTokens = 0
  for (const message of messages) {
    numTokens += calculateMessageTokens(message, encoder, constants)
  }
  // every reply is primed with <|start|>assistant<|message|>
  numTokens += 3
  return numTokens
}

/**
 * Calculate tokens in parallel for better performance
 */
export const calculateTokensParallel = (
  messages: Array<Message>,
  encoder: Encoder,
  constants: ReturnType<typeof getModelConstants>,
): Promise<number> => {
  if (messages.length === 0) {
    return Promise.resolve(0)
  }

  // Process messages in parallel
  const tokenCounts = Promise.all(
    messages.map((message) => {
      return Promise.resolve(
        calculateMessageTokens(message, encoder, constants),
      )
    }),
  )

  // Sum all token counts
  return tokenCounts.then((counts) => {
    const numTokens = counts.reduce((sum, count) => sum + count, 0)
    // every reply is primed with <|start|>assistant<|message|>
    return numTokens + 3
  })
}

/**
 * Get the corresponding encoder module based on encoding type
 */
const getEncodeChatFunction = async (encoding: string): Promise<Encoder> => {
  // Check for custom encoder first
  const customEncoder = encoderRegistry.getForModel(encoding)
  if (customEncoder) {
    return customEncoder
  }

  if (encodingCache.has(encoding)) {
    const cached = encodingCache.get(encoding)
    if (cached) {
      return cached
    }
  }

  const supportedEncoding = encoding as SupportedEncoding
  if (!(supportedEncoding in ENCODING_MAP)) {
    const fallbackModule = (await ENCODING_MAP.o200k_base()) as Encoder
    encodingCache.set(encoding, fallbackModule)
    return fallbackModule
  }

  const encodingModule = (await ENCODING_MAP[supportedEncoding]()) as Encoder
  encodingCache.set(encoding, encodingModule)
  return encodingModule
}

/**
 * Get tokenizer type from model information
 */
export const getTokenizerFromModel = (model: Model): string => {
  return model.capabilities.tokenizer || "o200k_base"
}

/**
 * Get model-specific constants for token calculation
 */
const getModelConstants = (model: Model) => {
  return model.id === "gpt-3.5-turbo" || model.id === "gpt-4" ?
      {
        funcInit: 10,
        propInit: 3,
        propKey: 3,
        enumInit: -3,
        enumItem: 3,
        funcEnd: 12,
      }
    : {
        funcInit: 7,
        propInit: 3,
        propKey: 3,
        enumInit: -3,
        enumItem: 3,
        funcEnd: 12,
      }
}

/**
 * Calculate tokens for a single parameter
 */
const calculateParameterTokens = (
  key: string,
  prop: unknown,
  context: {
    encoder: Encoder
    constants: ReturnType<typeof getModelConstants>
  },
): number => {
  const { encoder, constants } = context
  let tokens = constants.propKey

  // Early return if prop is not an object
  if (typeof prop !== "object" || prop === null) {
    return tokens
  }

  // Type assertion for parameter properties
  const param = prop as {
    type?: string
    description?: string
    enum?: Array<unknown>
    [key: string]: unknown
  }

  const paramName = key
  const paramType = param.type || "string"
  let paramDesc = param.description || ""

  // Handle enum values
  if (param.enum && Array.isArray(param.enum)) {
    tokens += constants.enumInit
    for (const item of param.enum) {
      tokens += constants.enumItem
      tokens += encoder.encode(String(item)).length
    }
  }

  // Clean up description
  if (paramDesc.endsWith(".")) {
    paramDesc = paramDesc.slice(0, -1)
  }

  // Encode the main parameter line
  const line = `${paramName}:${paramType}:${paramDesc}`
  tokens += encoder.encode(line).length

  // Handle additional properties (excluding standard ones)
  const excludedKeys = new Set(["type", "description", "enum"])
  for (const propertyName of Object.keys(param)) {
    if (!excludedKeys.has(propertyName)) {
      const propertyValue = param[propertyName]
      const propertyText =
        typeof propertyValue === "string" ? propertyValue : (
          JSON.stringify(propertyValue)
        )
      tokens += encoder.encode(`${propertyName}:${propertyText}`).length
    }
  }

  return tokens
}

/**
 * Calculate tokens for function parameters
 */
const calculateParametersTokens = (
  parameters: unknown,
  encoder: Encoder,
  constants: ReturnType<typeof getModelConstants>,
): number => {
  if (!parameters || typeof parameters !== "object") {
    return 0
  }

  const params = parameters as Record<string, unknown>
  let tokens = 0

  for (const [key, value] of Object.entries(params)) {
    if (key === "properties") {
      const properties = value as Record<string, unknown>
      if (Object.keys(properties).length > 0) {
        tokens += constants.propInit
        for (const propKey of Object.keys(properties)) {
          tokens += calculateParameterTokens(propKey, properties[propKey], {
            encoder,
            constants,
          })
        }
      }
    } else {
      const paramText =
        typeof value === "string" ? value : JSON.stringify(value)
      tokens += encoder.encode(`${key}:${paramText}`).length
    }
  }

  return tokens
}

/**
 * Calculate tokens for a single tool
 */
const calculateToolTokens = (
  tool: Tool,
  encoder: Encoder,
  constants: ReturnType<typeof getModelConstants>,
): number => {
  let tokens = constants.funcInit
  const func = tool.function
  const fName = func.name
  let fDesc = func.description || ""
  if (fDesc.endsWith(".")) {
    fDesc = fDesc.slice(0, -1)
  }
  const line = fName + ":" + fDesc
  tokens += encoder.encode(line).length
  if (
    typeof func.parameters === "object" // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    && func.parameters !== null
  ) {
    tokens += calculateParametersTokens(func.parameters, encoder, constants)
  }
  return tokens
}

/**
 * Calculate token count for tools based on model
 */
export const numTokensForTools = (
  tools: Array<Tool>,
  encoder: Encoder,
  constants: ReturnType<typeof getModelConstants>,
): number => {
  let funcTokenCount = 0
  for (const tool of tools) {
    funcTokenCount += calculateToolTokens(tool, encoder, constants)
  }
  funcTokenCount += constants.funcEnd
  return funcTokenCount
}

/**
 * Calculate the token count of messages, supporting multiple GPT encoders
 */
export const getTokenCount = async (
  payload: ChatCompletionsPayload,
  model: Model,
  options: { skipCache?: boolean } = {},
): Promise<{ input: number; output: number }> => {
  // Generate cache key
  const cacheKey = generateCacheKey({ payload, modelId: model.id })

  // Check cache if not skipping
  if (!options.skipCache) {
    const cached = tokenCountCache.get(cacheKey)
    if (cached) {
      return cached
    }
  }

  // Get tokenizer string
  const tokenizer = getTokenizerFromModel(model)

  // Get corresponding encoder module
  const encoder = await getEncodeChatFunction(tokenizer)

  const simplifiedMessages = payload.messages
  const inputMessages = simplifiedMessages.filter(
    (msg) => msg.role !== "assistant",
  )
  const outputMessages = simplifiedMessages.filter(
    (msg) => msg.role === "assistant",
  )

  const constants = getModelConstants(model)
  let inputTokens = calculateTokens(inputMessages, encoder, constants)
  if (payload.tools && payload.tools.length > 0) {
    inputTokens += numTokensForTools(payload.tools, encoder, constants)
  }
  const outputTokens = calculateTokens(outputMessages, encoder, constants)

  const result = {
    input: inputTokens,
    output: outputTokens,
  }

  // Record metrics
  tokenMetrics.record(inputTokens, outputTokens, model.id)

  // Store in cache
  if (!options.skipCache) {
    tokenCountCache.set(cacheKey, result)
  }

  return result
}
