import { Box } from '@mui/material'
import type { SocialImage } from './api'
import GallerySection from './GallerySection'
import { GalleryTile, ImagePreviewModal } from './GalleryMedia'
import { useGalleryImages } from './useGalleryImages'

export default function ImageGallery({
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
    <Box role="region" aria-label={label} sx={{
      display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 1,
    }}>
      {Array.from({ length: 10 }, (_, index) => {
        const image = images[index]
        return image ? <GalleryTile key={`${image.id}:${image.postUrl ?? ''}`}
          image={image} label={label}
          isLoaded={!!loaded[image.url]} isFailed={!!failed[image.url]}
          onLoad={() => markLoaded(image.url)} onError={() => markFailed(image)} onClick={() => clickImage(image)}
          sx={{ width: '100%' }} />
          : <Box key={`empty-${index}`} sx={{ aspectRatio: '1' }} />
      })}
    </Box>
    <ImagePreviewModal image={selected} images={images} label={label} previewBaseUrl={previewBaseUrl} onSelect={setSelected} onClose={() => setSelected(null)} />
  </GallerySection>
}
