import { useEffect, useState } from 'react'
import { Alert, Box, Button, ButtonBase, CircularProgress, Modal, Typography } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'
import type { SocialImage } from './api'

export function GalleryTile({ image, label, isLoaded, isFailed, onLoad, onError, onClick, sx }: {
  image: SocialImage
  label: string
  isLoaded: boolean
  isFailed: boolean
  onLoad: () => void
  onError: () => void
  onClick: () => void
  sx?: SxProps<Theme>
}) {
  return <ButtonBase aria-label={`展开 ${label} ${image.id}`} onClick={onClick} sx={[{
    aspectRatio: '1', minWidth: 0, borderRadius: 0.5, overflow: 'hidden', position: 'relative',
  }, ...(Array.isArray(sx) ? sx : sx ? [sx] : [])]}>
    {isFailed ? <Typography variant="caption" color="error">加载失败，点击重试</Typography> : <>
      {!isLoaded && <CircularProgress size={24} aria-label={`加载 ${label} ${image.id}`} sx={{ position: 'absolute' }} />}
      <Box component="img" src={image.url} alt={`${label} ${image.id}`}
        onLoad={onLoad} onError={onError}
        sx={{ width: '100%', height: '100%', objectFit: 'cover', visibility: isLoaded ? 'visible' : 'hidden' }} />
      {image.badge && <Typography component="span" variant="caption" sx={{
        position: 'absolute', top: 6, right: 6, px: 0.75, borderRadius: 0.5,
        bgcolor: image.kind === 'new_release' ? 'rgba(237, 108, 2, 0.9)' : 'rgba(0, 0, 0, 0.75)',
        color: 'white', lineHeight: 1.6,
      }}>{image.badge}</Typography>}
    </>}
  </ButtonBase>
}

function ImagePreview({ image, label, previewUrl }: { image: SocialImage; label: string; previewUrl: string | undefined }) {
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!previewUrl) return
    const controller = new AbortController()
    let objectUrl: string | undefined
    const load = async () => {
      const response = await fetch(previewUrl, {
        cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]),
      })
      if (!response.ok) {
        const body: { message?: string } = await response.json()
        throw new Error(body.message ?? `大图加载失败（HTTP ${response.status}）`)
      }
      const blob = await response.blob()
      if (controller.signal.aborted) return
      objectUrl = URL.createObjectURL(blob)
      const decoded = new Image()
      decoded.src = objectUrl
      await decoded.decode()
      if (!controller.signal.aborted) setPreview(objectUrl)
    }
    void load().catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Preview image failed:', image.id, reason)
      setError(reason instanceof Error ? reason.message : '大图加载失败')
    })
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [previewUrl, image.id, retry])
  const picture = <Box component="img" src={preview ?? image.url} alt={`${label} ${image.id}`}
    sx={{ maxWidth: '95vw', maxHeight: '85vh', objectFit: 'contain' }} />
  return <Box onClick={event => event.stopPropagation()} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', maxHeight: '95vh' }}>
    {image.postUrl ? <Box component="a" href={image.postUrl} target="_blank" rel="noopener noreferrer"
      aria-label={`查看 ${label} 原帖`} sx={{ display: 'flex' }}>{picture}</Box> : picture}
    {previewUrl && !preview && !error && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'white', p: 1 }}>
      <CircularProgress size={20} color="inherit" aria-label="加载大图" /><Typography variant="caption">加载大图中</Typography>
    </Box>}
    {error && <Alert severity="error" action={<Button onClick={() => { setError(null); setRetry(value => value + 1) }}>重试</Button>}>{error}</Alert>}
  </Box>
}

export function ImagePreviewModal({ image, label, previewBaseUrl, onClose }: {
  image: SocialImage | null
  label: string
  previewBaseUrl?: string | undefined
  onClose: () => void
}) {
  return <Modal open={!!image} onClose={onClose}
    slotProps={{ backdrop: { sx: { bgcolor: 'rgba(0, 0, 0, 0.8)' } } }}>
    <Box role="dialog" aria-label="图片预览" tabIndex={-1} onClick={onClose}
      sx={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', outline: 0 }}>
      {image && <ImagePreview key={image.id} image={image} label={label}
        previewUrl={previewBaseUrl ? `${previewBaseUrl}/${image.id}` : undefined} />}
    </Box>
  </Modal>
}
