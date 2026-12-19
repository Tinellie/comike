import { Box, IconButton, Paper, Stack, Typography } from '@mui/material'
import type { BoothListItem } from '../../api'
import { BoothImages, BoothLinks } from '../../BoothMedia'
import LocationText from '../../../locations/LocationText'

export interface BoothCardProps {
  booth: BoothListItem
  isLoggedIn: boolean
  genreText: (genre: string) => string
  onSelect: (booth: BoothListItem) => void
  onOpenEditor: (booth: BoothListItem, anchor: HTMLElement) => void
}

export default function BoothCard({
  booth,
  isLoggedIn,
  genreText,
  onSelect,
  onOpenEditor,
}: BoothCardProps) {
  return (
    <Paper
      variant="outlined"
      role="button"
      tabIndex={0}
      aria-label={`查看 ${booth.circle_name} 详情`}
      onClick={() => onSelect(booth)}
      onKeyDown={event => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          onSelect(booth)
        }
      }}
      sx={{
        display: 'flex',
        overflow: 'hidden',
        cursor: 'pointer',
        borderRadius: 1.5,
        '&:active': { bgcolor: 'action.hover' },
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
      }}
    >
      <Box
        aria-hidden="true"
        sx={{
          width: 5,
          flexShrink: 0,
          bgcolor: booth.colour || 'transparent',
        }}
      />

      <Box sx={{ display: 'flex', gap: 1.25, p: 1, flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
        <Box sx={{ width: 72, flexShrink: 0 }}>
          <BoothImages booth={booth} compact />
        </Box>

        <Stack spacing={0.4} sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 0.5 }}>
            <Typography
              variant="body2"
              sx={{
                fontWeight: 700,
                overflowWrap: 'anywhere',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                lineHeight: 1.3,
              }}
            >
              {booth.circle_name}
            </Typography>
            {isLoggedIn && (
              <IconButton
                size="small"
                aria-label={`${booth.circle_name} 操作`}
                onClick={event => {
                  event.stopPropagation()
                  onOpenEditor(booth, event.currentTarget)
                }}
                onKeyDown={event => event.stopPropagation()}
                sx={{ mt: -0.5, mr: -0.5, flexShrink: 0 }}
              >
                ⋯
              </IconButton>
            )}
          </Stack>

          <Typography variant="caption" color="text.secondary" noWrap>
            {booth.author_name || '—'} · <LocationText location={booth} /> · {booth.dayLabel}
          </Typography>

          {booth.genre && (
            <Typography variant="caption" color="text.secondary" noWrap>
              {genreText(booth.genre)}
            </Typography>
          )}

          {booth.memo?.trim() && (
            <Typography variant="caption" color="text.primary" noWrap>
              {booth.memo.trim()}
            </Typography>
          )}

          <Box sx={{ pt: 0.25 }}>
            <BoothLinks booth={booth} size={30} />
          </Box>
        </Stack>
      </Box>
    </Paper>
  )
}
