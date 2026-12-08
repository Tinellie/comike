import { useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Typography } from '@mui/material'
import type { BoothListItem } from './api'
import { useTextTranslations } from './useTextTranslations'

export default function BoothTags({ booth }: { booth: BoothListItem }) {
  const element = useRef<HTMLDivElement | null>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (visible || !element.current) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    })
    observer.observe(element.current)
    return () => observer.disconnect()
  }, [visible])
  const translations = useTextTranslations(booth.id, booth.colour, { tags: booth.tags }, visible)
  return <Box ref={element}>
    <Typography variant="caption" color="text.secondary" sx={{
      display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
      whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
    }}>{translations.text('tags', booth.tags, true) || '—'}</Typography>
    {translations.error && <Alert severity="warning"
      onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}
      action={<Button size="small" onClick={translations.retry}>重试</Button>}>{translations.error}</Alert>}
  </Box>
}
