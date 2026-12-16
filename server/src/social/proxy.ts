import { ProxyAgent } from 'undici'
import { recordActivityDetail } from '../activity.js'

const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNABORTED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
])

function errorRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : undefined
}

export function extractNetworkErrorCode(error: unknown): string | undefined {
  const top = errorRecord(error)
  const cause = errorRecord(top?.cause)
  const code = top?.code ?? cause?.code
  return typeof code === 'string' ? code : undefined
}

export function isNetworkTransportError(error: unknown): boolean {
  const code = extractNetworkErrorCode(error)
  if (code && RETRYABLE_NETWORK_CODES.has(code)) return true
  return error instanceof TypeError && error.message === 'fetch failed'
}

export type ProxyMode = 'proxy' | 'direct'

export class AutoProxy {
  private readonly label: string
  private readonly proxyUrl: string | undefined
  private readonly agent: ProxyAgent | undefined
  private mode: ProxyMode

  constructor(label: string, proxyUrl: string | undefined, envVarName: string) {
    this.label = label
    const trimmed = proxyUrl?.trim()
    if (trimmed) {
      let parsed: URL
      try {
        parsed = new URL(trimmed)
      } catch {
        throw new Error(`${envVarName} 必须是有效的 HTTP / HTTPS 代理地址`)
      }
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error(`${envVarName} 仅支持 HTTP / HTTPS 代理`)
      }
      this.proxyUrl = parsed.href
      this.agent = new ProxyAgent(parsed.href)
      this.mode = 'proxy'
    } else {
      this.mode = 'direct'
    }
  }

  get configured(): boolean {
    return Boolean(this.agent)
  }

  get currentMode(): ProxyMode {
    return this.mode
  }

  get proxyAgent(): ProxyAgent | undefined {
    return this.mode === 'proxy' ? this.agent : undefined
  }

  get activeProxyUrl(): string | undefined {
    return this.mode === 'proxy' ? this.proxyUrl : undefined
  }

  async fetch(
    request: typeof fetch,
    input: string | URL | Request,
    init: RequestInit = {},
    outerSignal?: AbortSignal,
    timeoutMs = 60_000,
  ): Promise<Response> {
    const buildInit = (mode: ProxyMode): RequestInit => {
      const attemptSignal = outerSignal
        ? AbortSignal.any([outerSignal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs)
      const base: RequestInit & { dispatcher?: ProxyAgent } = { ...init, signal: attemptSignal }
      if (mode === 'proxy' && this.agent) base.dispatcher = this.agent
      else delete base.dispatcher
      return base
    }

    if (!this.agent) {
      return request(input, buildInit('direct'))
    }

    const primaryMode = this.mode
    try {
      return await request(input, buildInit(primaryMode))
    } catch (error) {
      if (outerSignal?.aborted || !isNetworkTransportError(error)) throw error
      const fallbackMode: ProxyMode = primaryMode === 'proxy' ? 'direct' : 'proxy'
      const response = await request(input, buildInit(fallbackMode))
      if (this.mode !== fallbackMode) {
        this.mode = fallbackMode
        const code = extractNetworkErrorCode(error) ?? 'network_error'
        recordActivityDetail(
          '[网络模式]',
          `${this.label} ${primaryMode === 'proxy' ? '代理' : '直连'}失败（${code}），已自动切换为${fallbackMode === 'direct' ? '直连' : '代理'}`,
        )
      }
      return response
    }
  }

  async close(): Promise<void> {
    await this.agent?.close()
  }
}
