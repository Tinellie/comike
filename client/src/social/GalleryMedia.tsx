import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Box, Button, ButtonBase, CircularProgress, IconButton, Modal, Typography } from '@mui/material'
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
      <Box component="img" src={image.url} alt={`${label} ${image.id}`} draggable={false}
        onLoad={onLoad} onError={onError}
        sx={{ width: '100%', height: '100%', objectFit: 'cover', visibility: isLoaded ? 'visible' : 'hidden', userSelect: 'none' }} />
      {image.badge && <Typography component="span" variant="caption" sx={{
        position: 'absolute', top: 6, right: 6, px: 0.75, borderRadius: 0.5,
        bgcolor: image.kind === 'new_release' ? 'rgba(237, 108, 2, 0.9)' : 'rgba(0, 0, 0, 0.75)',
        color: 'white', lineHeight: 1.6,
      }}>{image.badge}</Typography>}
    </>}
  </ButtonBase>
}

function ImagePreview({
  image, label, previewUrl, suppressClickRef,
}: {
  image: SocialImage
  label: string
  previewUrl: string | undefined
  suppressClickRef: React.RefObject<boolean>
}) {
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
  const picture = <Box component="img" src={preview ?? image.url} alt={`${label} ${image.id}`} draggable={false}
    sx={{ maxWidth: '90vw', maxHeight: '85vh', objectFit: 'contain', userSelect: 'none' }} />
  return <Box onClick={event => event.stopPropagation()} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', maxHeight: '95vh' }}>
    {image.postUrl ? <Box component="a" href={image.postUrl} target="_blank" rel="noopener noreferrer" draggable={false}
      onClick={event => {
        if (suppressClickRef.current) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      aria-label={`查看 ${label} 原帖`} sx={{ display: 'flex' }}>{picture}</Box> : picture}
    {previewUrl && !preview && !error && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'white', p: 1 }}>
      <CircularProgress size={20} color="inherit" aria-label="加载大图" /><Typography variant="caption">加载大图中</Typography>
    </Box>}
    {error && <Alert severity="error" action={<Button onClick={() => { setError(null); setRetry(value => value + 1) }}>重试</Button>}>{error}</Alert>}
  </Box>
}

function ArrowGlyph({ direction }: { direction: 'left' | 'right' }) {
  return <Box component="svg" viewBox="0 0 24 24" aria-hidden sx={{ width: 28, height: 28, fill: 'currentColor' }}>
    <path d={direction === 'left'
      ? 'M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z'
      : 'M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z'} />
  </Box>
}

export function ImagePreviewModal({ image, images, label, previewBaseUrl, onSelect, onClose }: {
  image: SocialImage | null
  images?: SocialImage[]
  label: string
  previewBaseUrl?: string | undefined
  onSelect?: (image: SocialImage) => void
  onClose: () => void
}) {
  const list = useMemo(() => images ?? (image ? [image] : []), [images, image])
  const currentIndex = image ? list.findIndex(item => item.id === image.id && item.url === image.url) : -1
  const prevImage = currentIndex > 0 ? list[currentIndex - 1]! : null
  const nextImage = currentIndex >= 0 && currentIndex < list.length - 1 ? list[currentIndex + 1]! : null
  const hasPrev = Boolean(prevImage)
  const hasNext = Boolean(nextImage)
  const [dragX, setDragX] = useState(0)
  const [animating, setAnimating] = useState(false)
  const swipeTimerRef = useRef<number | undefined>(undefined)

  const commitSlide = useCallback((target: SocialImage | null) => {
    window.clearTimeout(swipeTimerRef.current)
    setAnimating(false)
    setDragX(0)
    if (target && onSelect) onSelect(target)
  }, [onSelect])

  const goPrev = useCallback(() => {
    if (prevImage && onSelect) commitSlide(prevImage)
  }, [prevImage, onSelect, commitSlide])
  const goNext = useCallback(() => {
    if (nextImage && onSelect) commitSlide(nextImage)
  }, [nextImage, onSelect, commitSlide])

  useEffect(() => {
    if (!image) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') { event.preventDefault(); goPrev() }
      else if (event.key === 'ArrowRight') { event.preventDefault(); goNext() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [image, goPrev, goNext])

  const pointerStartRef = useRef<{ id: number; x: number; y: number } | null>(null)
  const suppressClickRef = useRef(false)
  const resetSuppressTimerRef = useRef<number | undefined>(undefined)

  useEffect(() => () => {
    window.clearTimeout(swipeTimerRef.current)
    window.clearTimeout(resetSuppressTimerRef.current)
  }, [])

  useEffect(() => {
    if (!image) return
    const handlePointerMove = (event: PointerEvent) => {
      const start = pointerStartRef.current
      if (!start || start.id !== event.pointerId) return
      const dx = event.clientX - start.x
      const dy = event.clientY - start.y
      if (Math.hypot(dx, dy) > 8) {
        suppressClickRef.current = true
      }
      if (Math.abs(dx) > 5 && Math.abs(dx) >= Math.abs(dy) * 0.7) {
        const atEdge = (!hasPrev && dx > 0) || (!hasNext && dx < 0)
        setAnimating(false)
        setDragX(atEdge ? dx * 0.25 : dx)
      }
    }
    const handlePointerUp = (event: PointerEvent) => {
      const start = pointerStartRef.current
      if (!start || start.id !== event.pointerId) return
      pointerStartRef.current = null
      const dx = event.clientX - start.x
      const dy = event.clientY - start.y
      const threshold = Math.min(90, window.innerWidth * 0.18)
      if (Math.abs(dx) >= threshold && Math.abs(dx) > Math.abs(dy) && onSelect) {
        if (dx > 0 && prevImage) {
          suppressClickRef.current = true
          setAnimating(true)
          setDragX(window.innerWidth)
          window.clearTimeout(swipeTimerRef.current)
          swipeTimerRef.current = window.setTimeout(() => commitSlide(prevImage), 180)
        } else if (dx < 0 && nextImage) {
          suppressClickRef.current = true
          setAnimating(true)
          setDragX(-window.innerWidth)
          window.clearTimeout(swipeTimerRef.current)
          swipeTimerRef.current = window.setTimeout(() => commitSlide(nextImage), 180)
        } else {
          setAnimating(true)
          setDragX(0)
        }
      } else {
        setAnimating(true)
        setDragX(0)
      }
      window.clearTimeout(resetSuppressTimerRef.current)
      resetSuppressTimerRef.current = window.setTimeout(() => { suppressClickRef.current = false }, 80)
    }
    const handlePointerCancel = (event: PointerEvent) => {
      if (pointerStartRef.current?.id === event.pointerId) {
        pointerStartRef.current = null
        setAnimating(true)
        setDragX(0)
      }
    }
    window.addEventListener('pointermove', handlePointerMove)
    window.addEventListener('pointerup', handlePointerUp)
    window.addEventListener('pointercancel', handlePointerCancel)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerup', handlePointerUp)
      window.removeEventListener('pointercancel', handlePointerCancel)
    }
  }, [image, hasPrev, hasNext, prevImage, nextImage, onSelect, commitSlide])

  const handlePointerDown = (event: React.PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.pointerType === 'mouse') event.preventDefault()
    window.clearTimeout(swipeTimerRef.current)
    setAnimating(false)
    pointerStartRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    suppressClickRef.current = false
  }

  return <Modal open={!!image} onClose={() => { commitSlide(null); onClose() }}
    slotProps={{ backdrop: { sx: { bgcolor: 'rgba(0, 0, 0, 0.8)' } } }}>
    <Box role="dialog" aria-label="图片预览" tabIndex={-1}
      onPointerDown={handlePointerDown}
      onClick={() => {
        if (suppressClickRef.current) return
        commitSlide(null)
        onClose()
      }}
      sx={{
        position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        outline: 0, touchAction: 'none', userSelect: 'none', overflow: 'hidden',
      }}>
      {hasPrev && onSelect && <IconButton aria-label="上一张"
        onPointerDown={event => event.stopPropagation()}
        onClick={event => { event.stopPropagation(); goPrev() }}
        sx={{
          position: 'fixed', left: { xs: 8, sm: 20 }, top: '50%', transform: 'translateY(-50%)', zIndex: 2,
          color: 'white', bgcolor: 'rgba(0, 0, 0, 0.45)', '&:hover': { bgcolor: 'rgba(0, 0, 0, 0.7)' },
        }}>
        <ArrowGlyph direction="left" />
      </IconButton>}
      <Box style={{
        transform: `translate3d(${dragX}px, 0, 0)`,
        transition: animating ? 'transform 180ms ease-out' : 'none',
      }} sx={{
        position: 'relative', width: '100vw', height: '100vh',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>
        {prevImage && <Box sx={{
          position: 'absolute', left: '-100vw', width: '100vw', height: '100vh',
          display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
        }}>
          <Box component="img" src={prevImage.url} alt={`${label} ${prevImage.id}`} draggable={false}
            sx={{ maxWidth: '90vw', maxHeight: '85vh', objectFit: 'contain', userSelect: 'none' }} />
        </Box>}
        {image && <ImagePreview key={image.id} image={image} label={label}
          previewUrl={previewBaseUrl ? `${previewBaseUrl}/${image.id}` : undefined}
          suppressClickRef={suppressClickRef} />}
        {nextImage && <Box sx={{
          position: 'absolute', left: '100vw', width: '100vw', height: '100vh',
          display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
        }}>
          <Box component="img" src={nextImage.url} alt={`${label} ${nextImage.id}`} draggable={false}
            sx={{ maxWidth: '90vw', maxHeight: '85vh', objectFit: 'contain', userSelect: 'none' }} />
        </Box>}
      </Box>
      {hasNext && onSelect && <IconButton aria-label="下一张"
        onPointerDown={event => event.stopPropagation()}
        onClick={event => { event.stopPropagation(); goNext() }}
        sx={{
          position: 'fixed', right: { xs: 8, sm: 20 }, top: '50%', transform: 'translateY(-50%)', zIndex: 2,
          color: 'white', bgcolor: 'rgba(0, 0, 0, 0.45)', '&:hover': { bgcolor: 'rgba(0, 0, 0, 0.7)' },
        }}>
        <ArrowGlyph direction="right" />
      </IconButton>}
      {list.length > 1 && currentIndex >= 0 && <Typography variant="caption" sx={{
        position: 'fixed', bottom: 16, left: '50%', transform: 'translateX(-50%)',
        px: 1.5, py: 0.5, borderRadius: 2, bgcolor: 'rgba(0, 0, 0, 0.6)', color: 'white', pointerEvents: 'none',
      }}>
        {currentIndex + 1} / {list.length}{image?.badge ? ` · ${image.badge}` : ''}
      </Typography>}
    </Box>
  </Modal>
}
