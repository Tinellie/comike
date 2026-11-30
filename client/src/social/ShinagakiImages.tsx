import { useEffect, useState } from 'react'
import { Alert, Button, LinearProgress, Stack, Typography } from '@mui/material'
import ImageGallery from './ImageGallery'
import type { SocialGallery } from './api'
import { useShinagaki } from './shinagakiContext'

export default function ShinagakiImages({ boothId }: { boothId: string }) {
  const { refresh: refreshIndicators } = useShinagaki()
  const [gallery, setGallery] = useState<SocialGallery | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let timer: number | undefined
    const request = async (method: 'GET' | 'POST') => {
      const response = await fetch(`/api/social/twitter/shinagaki/booths/${boothId}`, {
        method, cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]),
      })
      if (!response.ok) {
        const body: { message?: string } = await response.json()
        throw new Error(body.message ?? `品书读取失败（HTTP ${response.status}）`)
      }
      return response.json() as Promise<SocialGallery>
    }
    const load = async () => {
      setLoading(true)
      const cached = await request('GET')
      if (controller.signal.aborted) return
      setGallery(cached)
      const updated = await request('POST')
      if (!controller.signal.aborted) { setGallery(updated); setError(null); void refreshIndicators() }
    }
    const refresh = () => {
      void load().catch((reason: unknown) => {
        if (controller.signal.aborted) return
        console.error('Shinagaki gallery failed:', reason)
        setError(reason instanceof Error ? reason.message : '品书读取失败')
      }).finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false)
          timer = window.setTimeout(refresh, 10 * 60_000 + 1_000)
        }
      })
    }
    refresh()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [boothId, retry, refreshIndicators])

  if (!loading && !error && !gallery?.images.length) return null
  return <Stack spacing={1}>
    <Typography variant="subtitle2">品書</Typography>
    {loading && <LinearProgress aria-label="同步品书" />}
    {error && <Alert severity="error" action={<Button onClick={() => { setError(null); setRetry(value => value + 1) }}>重试</Button>}>{error}</Alert>}
    {gallery && <ImageGallery images={gallery.images} label="品書" reserveSpace={gallery.images.length > 0} large />}
  </Stack>
}
