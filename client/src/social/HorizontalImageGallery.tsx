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
    <Box role="region" aria-label={label} tabIndex={expanded ? 0 : undefined} sx={{
      display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', gap: 1,
      overflowX: 'auto', overflowY: 'hidden',
      scrollbarWidth: 'thin',
    }}>
      {images.map(image => <GalleryTile key={`${image.id}:${image.postUrl ?? ''}`}
        image={image} label={label}
        isLoaded={!!loaded[image.url]} isFailed={!!failed[image.url]}
        onLoad={() => markLoaded(image.url)} onError={() => markFailed(image)} onClick={() => clickImage(image)}
        sx={{ width: GALLERY_ROW_HEIGHT, height: GALLERY_ROW_HEIGHT, flexShrink: 0 }} />)}
    </Box>
    <ImagePreviewModal image={selected} label={label} previewBaseUrl={previewBaseUrl} onClose={() => setSelected(null)} />
  </GallerySection>
}
