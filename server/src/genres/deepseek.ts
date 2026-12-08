import { recordActivityError } from '../activity.js'

export interface DeepSeekJsonOptions {
  webSearch?: boolean
  reasoningEffort?: 'low' | 'medium' | 'high'
  signal?: AbortSignal
}

export async function deepseekJson(
  input: string,
  instructions: string,
  apiKey: string,
  request: typeof fetch = fetch,
  options: DeepSeekJsonOptions = {},
): Promise<unknown> {
  const webSearch = options.webSearch ?? true
  const payload = JSON.stringify({
    model: 'deepseek-flash',
    reasoning: { effort: options.reasoningEffort ?? 'high' },
    ...(webSearch ? { tools: [{ type: 'deepseek_web_search' }] } : {}),
    max_output_tokens: 8192,
    instructions,
    input,
  })
  const redact = (value: string) => apiKey ? value.replaceAll(apiKey, '[REDACTED]') : value
  console.info('DeepSeek 请求正文:', redact(payload))
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(180_000)])
    : AbortSignal.timeout(180_000)
  const response = await request('https://api.deepseek.com/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    signal,
    body: payload,
  })
  const responseText = await response.text()
  console.info(`DeepSeek 响应正文（HTTP ${response.status}）:`, redact(responseText))
  if (!response.ok) {
    const err = new Error(`DeepSeek 请求失败（HTTP ${response.status}）`)
    recordActivityError(err, { status: response.status, body: responseText })
    throw err
  }
  let body: unknown
  try { body = JSON.parse(responseText) } catch {
    const err = new Error('DeepSeek 响应不是有效 JSON')
    recordActivityError(err, { body: responseText })
    throw err
  }
  if (!body || typeof body !== 'object' || !('status' in body) || body.status !== 'completed'
    || !('output' in body) || !Array.isArray(body.output)) {
    const err = new Error('DeepSeek 未返回完整结果')
    recordActivityError(err, body)
    throw err
  }
  const text = body.output.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object' || !('type' in item) || item.type !== 'message'
      || !('content' in item) || !Array.isArray(item.content)) return []
    return item.content.flatMap((part: unknown) => part && typeof part === 'object'
      && 'type' in part && part.type === 'output_text' && 'text' in part && typeof part.text === 'string'
      ? [part.text] : [])
  }).join('')
  if (!text.trim()) throw new Error('DeepSeek 未返回最终译文')
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```\s*$/i.exec(text.trim())
  try { return JSON.parse(fenced?.[1] ?? text) } catch {
    const err = new Error('DeepSeek 返回了无效 JSON')
    recordActivityError(err, { text })
    throw err
  }
}
