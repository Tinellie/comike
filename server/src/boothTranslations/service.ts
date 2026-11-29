import { nameHash } from '../genres/translation.js'
import { targetLanguage, translateText } from './translation.js'
import type { Field, Selection } from './translation.js'
import type { TextStore } from './repository.js'

export class TextService {
  private readonly store: TextStore
  private readonly apiKey: string | undefined
  private readonly translate: typeof translateText
  private readonly jobs = new Map<string, () => Promise<void>>()
  private readonly failures = new Map<string, { message: string; time: number }>()
  private running = 0
  constructor(store: TextStore, apiKey: string | undefined, translate = translateText) {
    this.store = store; this.apiKey = apiKey; this.translate = translate
  }
  async read(userId: string, boothId: string, fields: Field[], selection: Selection, retry: boolean) {
    const sources = await this.store.sources(userId, boothId, fields)
    if (selection === 'ja') {
      return { fields: sources.map(({ field, source }) => ({ field, source, translation: source })), pending: false }
    }
    const results = []
    let pending = false
    for (const { field, source } of sources) {
      const parts = field === 'tags' ? source.split(/([,，])/u) : [source]
      const translations: string[] = []
      let complete = true
      let error: string | undefined
      for (const [index, part] of parts.entries()) {
        const text = field === 'tags' ? part.trim() : part
        if ((field === 'tags' && index % 2 === 1) || !text) {
          translations.push(part)
          continue
        }
        const language = targetLanguage(text, selection)
        const hash = nameHash(text)
        const key = nameHash(JSON.stringify([hash, field, language]))
        const cached = await this.store.get(hash, field, language)
        if (cached !== null) {
          translations.push(field === 'tags' ? part.replace(text, () => cached) : cached)
          continue
        }
        complete = false
        let failure = this.failures.get(key)
        if (failure && retry && Date.now() - failure.time >= 60_000) {
          this.failures.delete(key); failure = undefined
        }
        if (failure) { error ??= failure.message; continue }
        if (!this.apiKey) { error ??= '服务端未配置 DEEPSEEK_API_KEY'; continue }
        if (Buffer.byteLength(text, 'utf8') > 24000) {
          error ??= '文本超过单次翻译的 24000 字节上限'; continue
        }
        if (!this.jobs.has(key)) {
          if (this.jobs.size >= 200) { error ??= '文本翻译队列已满，请稍后重试'; continue }
          this.jobs.set(key, async () => {
            await this.store.withLock(key, async () => {
              if (await this.store.get(hash, field, language) !== null) return
              const current = await this.store.sources(userId, boothId, [field])
              if (!current.some(item => item.source === source)) return
              const translated = await this.translate(text, field, language, this.apiKey!)
              await this.store.save(hash, field, language, translated)
            })
          })
        }
        pending = true
      }
      results.push({ field, source, ...(complete ? { translation: translations.join('') } : {}),
        ...(error ? { error } : {}) })
    }
    this.drain()
    return { fields: results, pending }
  }
  private readonly active = new Set<string>()
  private drain() {
    for (const [key, job] of this.jobs) {
      if (this.running >= 2) break
      if (this.active.has(key)) continue
      this.active.add(key); this.running++
      void job().catch((error: unknown) => {
        console.error('Booth text translation failed:', error)
        if (this.failures.size >= 200) this.failures.delete(this.failures.keys().next().value!)
        this.failures.set(key, { message: error instanceof Error ? error.message : '文本翻译失败', time: Date.now() })
      }).finally(() => {
        this.jobs.delete(key); this.active.delete(key); this.running--; this.drain()
      })
    }
  }
}
