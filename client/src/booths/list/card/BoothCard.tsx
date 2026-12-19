import { Box, IconButton, Stack, Typography } from '@mui/material'
import type { BoothListItem } from '../../api'
import { BoothLinks } from '../../BoothMedia'
import { hallColor } from '../../../locations/hallColors'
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
  const locationColor = hallColor(booth.hall) ?? undefined
  const memoText = booth.memo?.trim() ? booth.memo.trim() : null

  return (
    <Box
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
        alignItems: 'stretch',
        borderBottom: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        overflow: 'hidden',
        cursor: 'pointer',
        '&:active': { bgcolor: 'action.hover' },
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 },
      }}
    >
      {/* 左侧加宽直边收藏色竖块 */}
      <Box
        aria-hidden="true"
        sx={{
          width: 10,
          flexShrink: 0,
          bgcolor: booth.colour || 'transparent',
        }}
      />

      {/* 贴边竖向社团图 */}
      <Box sx={{
        width: 68,
        minHeight: 92,
        flexShrink: 0,
        alignSelf: 'stretch',
        overflow: 'hidden',
        bgcolor: 'action.hover',
      }}>
        {booth.imageUrls[0] && (
          <Box
            component="img"
            src={booth.imageUrls[0]}
            alt=""
            loading="lazy"
            decoding="async"
            onError={event => { event.currentTarget.hidden = true }}
            sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
        )}
      </Box>

      {/* 右侧信息区（保留位置/日期、社团+作者、类别、Links 图标、可选 Memo） */}
      <Stack
        spacing={0.375}
        sx={{ flex: 1, minWidth: 0, px: 1.125, py: 0.875, justifyContent: 'center' }}
      >
        {/* 第 1 行：位置 · 日期 | 操作 */}
        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
          <Typography
            variant="body2"
            sx={{ fontWeight: 600, fontSize: '0.8rem', lineHeight: 1.2, color: locationColor }}
            noWrap
          >
            <LocationText location={booth} />
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.75rem', lineHeight: 1.2 }} noWrap>
            {booth.dayLabel}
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
              sx={{ ml: 'auto', p: 0.125, lineHeight: 1, flexShrink: 0 }}
            >
              ⋯
            </IconButton>
          )}
        </Stack>

        {/* 第 2 行：社团名 + 作者 */}
        <Typography
          variant="body2"
          sx={{ fontWeight: 700, fontSize: '0.9rem', lineHeight: 1.25 }}
          noWrap
        >
          {booth.circle_name}
          {booth.author_name && (
            <Typography
              component="span"
              variant="caption"
              color="text.secondary"
              sx={{ fontWeight: 400, ml: 0.625, fontSize: '0.75rem' }}
            >
              {booth.author_name}
            </Typography>
          )}
        </Typography>

        {/* 第 3 行：类别 | 社交链接图标 */}
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 0.75 }}>
          <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 0, fontSize: '0.75rem' }} noWrap>
            {booth.genre ? genreText(booth.genre) : '—'}
          </Typography>
          <Box sx={{ flexShrink: 0 }}>
            <BoothLinks booth={booth} size={28} />
          </Box>
        </Stack>

        {/* 第 4 行（可选）：单行 Memo */}
        {memoText && (
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.75rem', lineHeight: 1.25 }} noWrap>
            {memoText}
          </Typography>
        )}
      </Stack>
    </Box>
  )
}
