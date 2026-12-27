import { load } from 'cheerio'
import { catalogOrigin, isLoginPage, LoginRequiredError } from '../crawler/parser.js'
import type { CorporateBoothRecord } from './types.js'

export const corporateSyllabaryUrl = `${catalogOrigin}/Booth/Syllabary`

export function parseCorporateSyllabary(html: string, pageUrl: string): string[] {
  if (isLoginPage(pageUrl, html)) throw new LoginRequiredError()
  const $ = load(html)
  const ids = new Set<string>()
  $('a[href]').each((_, node) => {
    const href = $(node).attr('href')
    if (!href) return
    let url: URL
    try {
      url = new URL(href, catalogOrigin)
    } catch {
      return
    }
    if (url.origin !== catalogOrigin) return
    const match = /^\/Booth\/(\d+)\/?$/i.exec(url.pathname)
    if (match) ids.add(match[1]!)
  })
  if (ids.size === 0) {
    throw new Error('未在企业五十音列表页中找到任何企业摊位链接')
  }
  return [...ids]
}

export function parseCorporateDetail(
  html: string,
  expectedId: string,
): { booth: CorporateBoothRecord; imageUrl: string | null } {
  const sourceUrl = `${catalogOrigin}/Booth/${expectedId}`
  if (isLoginPage(sourceUrl, html)) throw new LoginRequiredError()
  const $ = load(html)

  function cell(label: string) {
    const th = $('.md-itemtable tr th, table tr th')
      .filter((_, node) => $(node).text().trim() === label)
      .first()
    return th.length ? th.next('td') : null
  }

  function readText(label: string, multiline = false): string {
    const td = cell(label)
    if (!td) return ''
    const clone = td.clone()
    clone.find('script, style').remove()
    if (multiline) {
      clone.find('br').replaceWith('\n')
      clone.find('p, div, li, blockquote, pre').before('\n').after('\n')
      return clone
        .text()
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map(line => line.replace(/[^\S\n]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    }
    return clone.text().replace(/\s+/g, ' ').trim()
  }

  const boothName = readText('ブース名')
  const rawBoothNumber = readText('ブース番号').normalize('NFKC').replace(/\s+/g, ' ').trim()
  if (!boothName) {
    throw new Error(`企业摊位 ${expectedId} 缺少字段：ブース名`)
  }
  if (!rawBoothNumber) {
    throw new Error(`企业摊位 ${expectedId} 缺少字段：ブース番号`)
  }

  const description = readText('出展内容', true) || null

  let officialUrl: string | null = null
  const linkCell = cell('公式リンク')
  if (linkCell) {
    const href = linkCell.find('a[href]').first().attr('href')?.trim()
    const candidate = href || readText('公式リンク')
    if (candidate) {
      try {
        const parsed = new URL(candidate)
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          officialUrl = parsed.href
        }
      } catch {
        officialUrl = null
      }
    }
  }

  let imageUrl: string | null = null
  $('img[src]').each((_, node) => {
    if (imageUrl) return
    const src = $(node).attr('src')?.trim()
    if (!src || /noimage/i.test(src)) return
    let url: URL
    try {
      url = new URL(src, catalogOrigin)
    } catch {
      return
    }
    if (url.origin === catalogOrigin && /^\/Booth\/Image\/(\d+)\/?$/i.test(url.pathname)) {
      imageUrl = url.href
    }
  })

  const booth: CorporateBoothRecord = {
    id: expectedId,
    event_id: expectedId.length >= 4 ? expectedId.slice(0, 3) : '',
    booth_name: boothName,
    booth_number: rawBoothNumber,
    description,
    official_url: officialUrl,
    image: null,
    source_url: sourceUrl,
    last_crawled_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
  }

  return { booth, imageUrl }
}
