import type { ReactNode } from 'react'
import { Alert, Box, Button, LinearProgress, Stack, Typography } from '@mui/material'

// Exact height of a 5x2 grid of square tiles with 8px (spacing 1) gap:
// tile = (100cqi - 4 * 8px) / 5, height = 2 * tile + 8px
export const GALLERY_ROW_HEIGHT = 'calc((100cqi - 32px) * 2 / 5 + 8px)'

export interface GallerySectionProps {
  title: string
  expanded: boolean
  loading?: boolean
  loadingLabel?: string
  error?: string | null
  onRetry?: () => void
  imageError?: boolean
  onRetryImages?: () => void
  children?: ReactNode
}

export default function GallerySection({
  title, expanded, loading = false, loadingLabel, error, onRetry, imageError = false, onRetryImages, children,
}: GallerySectionProps) {
  return <Stack>
    <Typography variant="subtitle2">{title}</Typography>
    <Box sx={{ height: 18, display: 'flex', alignItems: 'center' }}>
      {loading && <LinearProgress aria-label={loadingLabel ?? `同步 ${title}`} sx={{ height: 2, width: '100%' }} />}
    </Box>
    {error && <Alert severity="error" sx={{ mb: 1 }} action={onRetry && <Button onClick={onRetry}>重试</Button>}>{error}</Alert>}
    {imageError && <Alert severity="error" sx={{ mb: 1 }} action={onRetryImages && <Button onClick={onRetryImages}>重试</Button>}>图片加载失败</Alert>}
    <Box sx={{ containerType: 'inline-size' }}>
      <Box aria-hidden={!expanded} inert={!expanded} sx={{
        height: expanded ? 'auto' : 0,
        minHeight: expanded ? GALLERY_ROW_HEIGHT : 0,
        overflow: expanded ? 'visible' : 'hidden',
      }}>
        {children}
      </Box>
    </Box>
  </Stack>
}
