const SENSITIVE_KEY_PATTERN = /(?:cookie|authorization|api[-_]?key|password|passwd|secret|token|session|credential|headers)/i
const SENSITIVE_VALUE_PATTERN = /\b(?:Bearer\s+\S+|comike_session=[^;\s]+|ct0=[^;\s]+|auth_token=[^;\s]+)\b/gi

const DEFAULT_MAX_LINES = 10
const DEFAULT_MAX_CHARS_PER_LINE = 240
const DEFAULT_MAX_DEPTH = 4
const DEFAULT_MAX_KEYS = 30
const DEFAULT_MAX_ARRAY_ITEMS = 20

function sanitizeString(value: string) {
  return value.replace(SENSITIVE_VALUE_PATTERN, '[REDACTED]')
}

export function redactForLog(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return sanitizeString(value)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'symbol' || typeof value === 'function') return String(value)
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString() : 'Invalid Date'
  if (value instanceof URL) return sanitizeString(value.href)
  if (Buffer.isBuffer(value)) return `<Buffer ${value.length} bytes>`
  if (typeof value !== 'object') return String(value)
  if (seen.has(value)) return '[Circular]'
  if (depth >= DEFAULT_MAX_DEPTH) return Array.isArray(value) ? `[Array(${value.length})]` : '[Object]'
  seen.add(value)
  try {
    if (Array.isArray(value)) {
      const items = value.slice(0, DEFAULT_MAX_ARRAY_ITEMS).map(item => redactForLog(item, depth + 1, seen))
      if (value.length > DEFAULT_MAX_ARRAY_ITEMS) items.push(`... (${value.length - DEFAULT_MAX_ARRAY_ITEMS} more items)`)
      return items
    }
    const output: Record<string, unknown> = {}
    if (value instanceof Error) {
      output.name = value.name
      output.message = sanitizeString(value.message)
      if ('code' in value && value.code !== undefined) output.code = redactForLog(value.code, depth + 1, seen)
      if ('status' in value && value.status !== undefined) output.status = redactForLog(value.status, depth + 1, seen)
      if (value.cause !== undefined) output.cause = redactForLog(value.cause, depth + 1, seen)
    }
    const entries = Object.entries(value as Record<string, unknown>)
    let count = 0
    for (const [key, entry] of entries) {
      if (key === 'stack' || key === 'config' || key === 'request' || key === 'req' || key === 'socket') continue
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        output[key] = '[REDACTED]'
        continue
      }
      if (count >= DEFAULT_MAX_KEYS) {
        output['...'] = `(${entries.length - count} more keys)`
        break
      }
      if (entry !== undefined) {
        output[key] = redactForLog(entry, depth + 1, seen)
        count++
      }
    }
    return output
  } finally {
    seen.delete(value)
  }
}

export function truncateMultiline(
  text: string,
  maxLines = DEFAULT_MAX_LINES,
  maxCharsPerLine = DEFAULT_MAX_CHARS_PER_LINE,
): string[] {
  const normalized = sanitizeString(text)
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
  const rawLines = normalized.split('\n')
  while (rawLines.length > 1 && rawLines[rawLines.length - 1] === '') rawLines.pop()
  const totalLines = rawLines.length
  const limited = rawLines.slice(0, maxLines).map(line => (
    line.length > maxCharsPerLine ? `${line.slice(0, maxCharsPerLine)}...` : line
  ))
  if (totalLines > maxLines) limited.push(`... (共 ${totalLines} 行)`)
  return limited
}

function tryPrettyJson(text: string): string {
  const trimmed = text.trim()
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      return JSON.stringify(redactForLog(parsed), null, 2)
    } catch {
      return text
    }
  }
  return text
}

function stringifyPayload(value: unknown): string {
  if (typeof value === 'string') return tryPrettyJson(value)
  const sanitized = redactForLog(value)
  if (typeof sanitized === 'string') return tryPrettyJson(sanitized)
  try {
    return JSON.stringify(sanitized, null, 2) ?? String(sanitized)
  } catch {
    return String(value)
  }
}

export function formatErrorForLog(
  error: unknown,
  raw?: unknown,
  maxLines = DEFAULT_MAX_LINES,
): { headline: string; bodyLines: string[] } {
  let headline: string
  if (error instanceof Error) {
    headline = error.name && error.name !== 'Error'
      ? `${error.name}: ${sanitizeString(error.message)}`
      : sanitizeString(error.message || error.name)
  } else if (typeof error === 'string') {
    headline = sanitizeString(error)
  } else if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    headline = sanitizeString(error.message)
  } else {
    headline = sanitizeString(String(error))
  }
  headline = headline.replace(/[\r\n\x00-\x1f\x7f]/g, ' ').trim()
  if (headline.length > 300) headline = `${headline.slice(0, 300)}...`

  let payload: unknown = raw
  if (payload === undefined && error !== undefined) {
    if (error instanceof Error) {
      const sanitized = redactForLog(error) as Record<string, unknown>
      // Only emit the structured object if it carries extra details beyond name/message, or include stack head
      const extraKeys = Object.keys(sanitized).filter(k => k !== 'name' && k !== 'message')
      if (extraKeys.length > 0) {
        payload = sanitized
      } else if (error.stack) {
        payload = error.stack
      }
    } else if (typeof error === 'object' && error !== null) {
      payload = error
    }
  }

  if (payload === undefined || payload === null || payload === '') {
    return { headline, bodyLines: [] }
  }
  const text = stringifyPayload(payload)
  const bodyLines = text.trim() ? truncateMultiline(text, maxLines) : []
  return { headline, bodyLines }
}

export async function readErrorResponseBody(response: Response, maxBytes = 16 * 1024): Promise<unknown> {
  if (!response.body || typeof response.body.getReader !== 'function') {
    await response.body?.cancel?.().catch(() => {})
    if (typeof response.text === 'function') {
      try {
        const text = (await response.text()).trim()
        if (!text) return undefined
        const clipped = text.length > maxBytes ? `${text.slice(0, maxBytes)}\n... (响应体已截断，超过 ${maxBytes} 字符)` : text
        try { return JSON.parse(clipped) as unknown } catch { return clipped }
      } catch {
        return undefined
      }
    }
    return undefined
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  let truncated = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      const remaining = maxBytes - total
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining))
        total += remaining
        truncated = true
        await reader.cancel().catch(() => {})
        break
      }
      chunks.push(value)
      total += value.byteLength
    }
  } catch {
    return undefined
  }
  if (!total) return undefined
  const rawText = Buffer.concat(chunks).toString('utf8').trim()
  if (!rawText) return undefined
  if (!truncated) {
    try {
      return JSON.parse(rawText) as unknown
    } catch {
      return rawText
    }
  }
  return `${rawText}\n... (响应体已截断，超过 ${maxBytes} 字节)`
}
