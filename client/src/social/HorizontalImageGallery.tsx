import { useEffect, useRef, useState } from 'react'
import type React from 'react'
import { Box } from '@mui/material'
import type { SocialImage } from './api'
import GallerySection, { GALLERY_ROW_HEIGHT } from './GallerySection'
import { GalleryTile, ImagePreviewModal } from './GalleryMedia'
import { useGalleryImages } from './useGalleryImages'

export default function HorizontalImageGallery({
  title, images, label, reserveSpace, previewBaseUrl, loading, loadingLabel, error, onRetry,
}: {
  title: string
  images: SocialImage[]
  label: string
  reserveSpace: boolean
  previewBaseUrl?: string | undefined
  loading?: boolean
  loadingLabel?: string
  error?: string | null
  onRetry?: () => void
}) {
  const {
    selected, setSelected, loaded, failed, expanded, hasLoadError, markLoaded, markFailed, clickImage, retryAll,
  } = useGalleryImages(images, reserveSpace)

  const scrollerRef = useRef<HTMLDivElement | null>(null)
  const dragStateRef = useRef<{ startX: number; startScrollLeft: number; moved: boolean } | null>(null)
  const suppressClickRef = useRef(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!dragging) return
    const handleMouseMove = (event: MouseEvent) => {
      const state = dragStateRef.current
      const el = scrollerRef.current
      if (!state || !el) return
      const dx = event.clientX - state.startX
      if (Math.abs(dx) > 5) {
        state.moved = true
        suppressClickRef.current = true
      }
      el.scrollLeft = state.startScrollLeft - dx
    }
    const handleMouseUp = () => {
      dragStateRef.current = null
      setDragging(false)
      window.setTimeout(() => { suppressClickRef.current = false }, 50)
    }
    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [dragging])

  const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !scrollerRef.current) return
    event.preventDefault()
    dragStateRef.current = {
      startX: event.clientX,
      startScrollLeft: scrollerRef.current.scrollLeft,
      moved: false,
    }
    suppressClickRef.current = false
    setDragging(true)
  }

  useEffect(() => {
    const el = scrollerRef.current
    if (!el) return
    const handleWheel = (event: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
      if (delta === 0) return
      const atLeft = el.scrollLeft <= 0 && delta < 0
      const atRight = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1 && delta > 0
      if (atLeft || atRight) return
      event.preventDefault()
      el.scrollLeft += delta
    }
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [images.length])

  return <GallerySection
    title={title}
    expanded={expanded}
    loading={loading}
    loadingLabel={loadingLabel}
    error={error}
    onRetry={onRetry}
    imageError={hasLoadError}
    onRetryImages={retryAll}
  >
    <Box ref={scrollerRef} role="region" aria-label={label} tabIndex={expanded ? 0 : undefined}
      onMouseDown={handleMouseDown}
      onClickCapture={event => {
        if (suppressClickRef.current) {
          event.preventDefault()
          event.stopPropagation()
          suppressClickRef.current = false
        }
      }}
      sx={{
        display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', gap: 1,
        overflowX: 'auto', overflowY: 'hidden',
        scrollbarWidth: 'thin',
        cursor: dragging ? 'grabbing' : 'grab',
        userSelect: 'none',
      }}>
      {images.map(image => <GalleryTile key={`${image.id}:${image.postUrl ?? ''}`}
        image={image} label={label}
        isLoaded={!!loaded[image.url]} isFailed={!!failed[image.url]}
        onLoad={() => markLoaded(image.url)} onError={() => markFailed(image)} onClick={() => clickImage(image)}
        sx={{ width: GALLERY_ROW_HEIGHT, height: GALLERY_ROW_HEIGHT, flexShrink: 0 }} />)}
    </Box>
    <ImagePreviewModal image={selected} images={images} label={label} previewBaseUrl={previewBaseUrl} onSelect={setSelected} onClose={() => setSelected(null)} />
  </GallerySection>
}
