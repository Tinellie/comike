import { useState } from 'react'
import type { SocialImage } from './api'

export function useGalleryImages(images: SocialImage[], reserveSpace: boolean) {
  const [selected, setSelected] = useState<SocialImage | null>(null)
  const [loaded, setLoaded] = useState<Record<string, boolean>>({})
  const [failed, setFailed] = useState<Record<string, boolean>>({})
  const expanded = images.length > 0 && (reserveSpace || images.some(image => loaded[image.url]))
  const hasLoadError = !expanded && images.some(image => failed[image.url])

  const markLoaded = (url: string) => setLoaded(value => ({ ...value, [url]: true }))
  const markFailed = (image: SocialImage) => {
    console.error('Gallery image failed:', image.id)
    setFailed(value => ({ ...value, [image.url]: true }))
  }
  const clickImage = (image: SocialImage) => {
    if (failed[image.url]) {
      setFailed(value => ({ ...value, [image.url]: false }))
      setLoaded(value => ({ ...value, [image.url]: false }))
    } else if (loaded[image.url]) {
      setSelected(image)
    }
  }
  const retryAll = () => setFailed({})

  return { selected, setSelected, loaded, failed, expanded, hasLoadError, markLoaded, markFailed, clickImage, retryAll }
}
