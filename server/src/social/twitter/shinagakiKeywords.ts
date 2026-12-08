// Local keyword matcher for candidate shinagaki / new-release tweets crawled from a user's media tab.
// Broad recall is intentional here; DeepSeek AI performs the final semantic classification.

export const JAPANESE_SHINAGAKI_KEYWORDS = [
  'お品書き',
  '品書き',
  'お品書',
  '品書',
  'おしながき',
  'しながき',
  '頒布物',
  '頒布',
  '新刊',
  '新作',
  '新グッズ',
  '新譜',
  '既刊',
  'ラインナップ',
  '会場限定',
  '会場頒布',
  '画集',
  'イラスト集',
  '抱き枕',
  'タペストリー',
  'アクスタ',
  'アクリルスタンド',
  'お品',
] as const

export const KOREAN_SHINAGAKI_KEYWORDS = [
  '인포',
  '신간',
  '굿즈',
  '라인업',
  '카탈로그',
  '품목',
  '회지',
  '현장수령',
  '선입금',
  '부스',
] as const

export const CHINESE_SHINAGAKI_KEYWORDS = [
  '品书',
  '摊宣',
  '攤宣',
  '新品',
  '场贩',
  '場販',
  '场领',
  '場領',
  '摊位',
  '攤位',
] as const

export const ENGLISH_SHINAGAKI_KEYWORDS = [
  'catalog',
  'catalogue',
  'menu',
  'shinagaki',
  'lineup',
  'line-up',
  'merch',
  'new release',
  'new book',
  'pricelist',
  'price list',
  'doujin',
  'booth',
  'goods',
] as const

export const EVENT_SHORT_KEYWORDS = [
  'コミケ',
  '夏コミ',
  '冬コミ',
  'コミケット',
  'comiket',
  'comic1',
  'コミ1',
  'コミティア',
  'comitia',
  'コミトレ',
  'こみトレ',
  'サンクリ',
  '例大祭',
  '紅楼夢',
  '俺の嫁',
  '俺嫁',
  'スパコミ',
  'コミシティ',
  'comic city',
  '砲雷撃戦',
  'ワンフェス',
  'ゲムマ',
  '文学フリマ',
  '技術書典',
  'オンリー',
  '서코',
  '일페',
  '디페',
] as const

const SUBSTRING_KEYWORDS: readonly string[] = [
  ...JAPANESE_SHINAGAKI_KEYWORDS,
  ...KOREAN_SHINAGAKI_KEYWORDS,
  ...CHINESE_SHINAGAKI_KEYWORDS,
  ...EVENT_SHORT_KEYWORDS,
]

// Match ASCII/English words with word boundaries so short tokens do not falsely trigger inside unrelated words.
const ENGLISH_PATTERNS: readonly { label: string; regex: RegExp }[] = ENGLISH_SHINAGAKI_KEYWORDS.map(keyword => ({
  label: keyword,
  regex: new RegExp(`(?<![a-z0-9])${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`, 'i'),
}))

const EXTRA_EVENT_PATTERNS: readonly { label: string; regex: RegExp }[] = [
  { label: 'C<edition>', regex: /(?<![a-z0-9])c(?:9\d|1\d{2})(?![a-z0-9])/i },
  { label: 'FF/PF/CWT/CP', regex: /(?<![a-z0-9])(?:ff|pf|cwt|cp)\d{2,3}(?![a-z0-9])/i },
  { label: 'M3', regex: /(?<![a-z0-9])m3[- ]?(?:20\d{2}|春|秋)/i },
]

export function matchShinagakiKeywords(text: string): string[] {
  if (!text) return []
  const normalized = text.normalize('NFKC')
  const lower = normalized.toLowerCase()
  const matched: string[] = []

  for (const keyword of SUBSTRING_KEYWORDS) {
    if (lower.includes(keyword.toLowerCase())) {
      matched.push(keyword)
    }
  }
  for (const { label, regex } of ENGLISH_PATTERNS) {
    if (regex.test(normalized)) matched.push(label)
  }
  for (const { label, regex } of EXTRA_EVENT_PATTERNS) {
    if (regex.test(normalized)) matched.push(label)
  }
  return matched
}

export function isPotentialShinagakiTweet(text: string): boolean {
  return matchShinagakiKeywords(text).length > 0
}
