import { useState } from 'react'
import { alpha, Box } from '@mui/material'

export default function GenreIcon({ url, color, onMissing, onLoaded, className, size = 32 }: {
  url: string | null | undefined
  color: string
  onMissing: (url: string) => void
  onLoaded: (url: string) => void
  className?: string
  size?: number
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  return <Box component="span" className={className} sx={{
    width: size, height: size, flexShrink: 0, boxSizing: 'border-box', border: '2px solid',
    borderColor: color, borderRadius: '50%', overflow: 'hidden', bgcolor: alpha(color, 0.12),
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.round(size * 0.45),
  }}>
    {url && failedUrl !== url ? <Box component="img" src={url} alt="" loading="lazy" decoding="async"
      onError={() => { setFailedUrl(url); onMissing(url) }}
      onLoad={() => onLoaded(url)}
      sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', transform: 'scale(1.44)' }} />
      : <Box component="span" aria-label="暂无可用头图" sx={{ color }}>?</Box>}
  </Box>
}
