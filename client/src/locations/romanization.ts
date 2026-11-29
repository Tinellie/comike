import { toRomaji } from 'wanakana'

export function islandSegments(island: string) {
  return island.split(/([\p{Script=Hiragana}\u3099\u309Aー]+|[\p{Script=Katakana}\u3099\u309A\uFF9E\uFF9Fー]+)/u)
    .filter(Boolean).map(text => {
      if (!/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return { text, reading: null }
      const romaji = toRomaji(text.normalize('NFKC'))
      const reading = /\p{Script=Katakana}/u.test(text) ? romaji.charAt(0).toUpperCase() + romaji.slice(1) : romaji
      return { text, reading: /^[a-z']+$/i.test(reading) ? reading : null }
    })
}
