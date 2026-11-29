import { useEffect, useRef, useState } from 'react'
import type { MapHall } from '../hall/halls'

export function usePdfImages(halls: MapHall[], visible: boolean) {
  const [images, setImages] = useState<ReadonlyMap<MapHall, HTMLImageElement>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const cache = useRef(new WeakMap<MapHall, HTMLImageElement>())

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    const urls: string[] = []
    async function load() {
      try {
        const entries = await Promise.all(halls.map(async hall => {
          const cached = cache.current.get(hall)
          if (cached) return [hall, cached] as const
          const pdf = hall.page.pdfPreview
          if (!pdf) throw new Error(`${hall.name ?? 'Hall'} 缺少 PDF 原图信息，请重新导出地图数据`)
          const response = await fetch(`/api/preview/${pdf.image}`, { signal: controller.signal, cache: 'no-store' })
          if (!response.ok) throw new Error(`PDF 原图加载失败（HTTP ${response.status}）`)
          const blob = await response.blob()
          if (controller.signal.aborted) throw controller.signal.reason
          const url = URL.createObjectURL(blob)
          urls.push(url)
          const image = new Image()
          image.src = url
          await image.decode()
          if (image.naturalWidth !== pdf.width || image.naturalHeight !== pdf.height) {
            throw new Error('PDF 原图尺寸与识别坐标不一致，请重新生成识别输出')
          }
          if (!controller.signal.aborted) cache.current.set(hall, image)
          return [hall, image] as const
        }))
        if (controller.signal.aborted) return
        setImages(new Map(entries))
        setError(null)
      } catch (reason) {
        if (controller.signal.aborted) return
        controller.abort()
        console.error('Map PDF image loading failed:', reason)
        setError(reason instanceof Error ? reason.message : 'PDF 原图加载失败')
      } finally {
        for (const url of urls) URL.revokeObjectURL(url)
      }
    }
    void load()
    return () => {
      controller.abort()
      for (const url of urls) URL.revokeObjectURL(url)
    }
  }, [halls, visible, attempt])

  return {
    images, error,
    clearError: () => setError(null),
    retry: () => { setError(null); setAttempt(value => value + 1) },
  }
}
