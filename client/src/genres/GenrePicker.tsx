import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, alpha, Box, Button, LinearProgress, Stack, TextField, Typography } from '@mui/material'
import GenreIcon from './GenreIcon'
import { useGenreIcons } from './useGenreIcons'

export interface GenrePickerItem {
  id: string
  iconKey: string
  label: string
  rawName?: string | null
  code?: string | null
  color: string
  count?: number
  muted?: boolean
}

export interface GenrePickerProps {
  items: readonly GenrePickerItem[]
  selectedIds: readonly string[] | null
  active: boolean
  onToggle: (item: GenrePickerItem) => void
  onSelectAll: () => void
  onClearAll: () => void
  selectAllLabel?: string
  clearAllLabel?: string
  headerSlot?: ReactNode
}

export default function GenrePicker({
  items,
  selectedIds,
  active,
  onToggle,
  onSelectAll,
  onClearAll,
  selectAllLabel = '全选',
  clearAllLabel = '清空',
  headerSlot,
}: GenrePickerProps) {
  const [keyword, setKeyword] = useState('')
  const allSelected = selectedIds === null

  const iconKeys = useMemo(
    () => [...new Set(items.map(item => item.iconKey))],
    [items],
  )
  const icons = useGenreIcons(iconKeys, active && iconKeys.length > 0)

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase()
    if (!q) return items
    return items.filter(item => {
      const label = item.label.toLowerCase()
      const raw = (item.rawName ?? '').toLowerCase()
      const code = (item.code ?? '').toLowerCase()
      return label.includes(q) || raw.includes(q) || code.includes(q)
    })
  }, [items, keyword])

  return (
    <Stack spacing={1.25}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <TextField
          type="search"
          size="small"
          fullWidth
          placeholder="搜索类别…"
          value={keyword}
          onChange={event => setKeyword(event.target.value)}
          slotProps={{ htmlInput: { 'aria-label': '搜索类别' } }}
        />
        <Button
          size="small"
          onClick={allSelected ? onClearAll : onSelectAll}
          sx={{ flexShrink: 0, minHeight: 32, px: 1 }}
        >
          {allSelected ? clearAllLabel : selectAllLabel}
        </Button>
      </Stack>

      {headerSlot}

      {icons.loading && <LinearProgress aria-label="加载类别头图" sx={{ borderRadius: 1 }} />}
      {icons.error && (
        <Alert
          severity="warning"
          sx={{ py: 0.25 }}
          action={<Button size="small" onClick={icons.retry}>重试</Button>}
        >
          {icons.error}
        </Alert>
      )}

      {filtered.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>
          无匹配类别
        </Typography>
      ) : (
        <Box sx={{
          display: 'grid',
          gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
          gap: 0.75,
        }}>
          {filtered.map(item => {
            const selected = allSelected || selectedIds.includes(item.id)
            const tooltip = item.code ? `${item.label} (${item.code})` : item.label
            return (
              <Box
                key={item.id}
                component="button"
                type="button"
                title={tooltip}
                aria-pressed={selected}
                onClick={() => onToggle(item)}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.875,
                  width: '100%',
                  minWidth: 0,
                  minHeight: 38,
                  px: 0.875,
                  py: 0.5,
                  borderRadius: 2,
                  border: '1px solid',
                  borderColor: selected ? alpha(item.color, 0.55) : 'divider',
                  bgcolor: selected ? alpha(item.color, 0.13) : 'transparent',
                  color: selected ? 'text.primary' : 'text.secondary',
                  opacity: item.muted ? 0.45 : 1,
                  textAlign: 'left',
                  cursor: 'pointer',
                  transition: 'background-color 120ms ease, border-color 120ms ease, opacity 120ms ease',
                  '&:hover': {
                    bgcolor: alpha(item.color, selected ? 0.21 : 0.08),
                    borderColor: alpha(item.color, selected ? 0.8 : 0.4),
                    opacity: 1,
                  },
                  '&:focus-visible': {
                    outline: '2px solid',
                    outlineColor: 'primary.main',
                    outlineOffset: 1,
                  },
                }}
              >
                <Box component="span" sx={{ display: 'inline-flex', opacity: selected ? 1 : 0.48 }}>
                  <GenreIcon
                    key={`${item.iconKey}:${icons.attempt}`}
                    size={26}
                    url={icons.urls.get(item.iconKey)}
                    color={item.color}
                    onMissing={icons.onMissing}
                    onLoaded={icons.onLoaded}
                  />
                </Box>
                <Typography
                  variant="body2"
                  noWrap
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    fontWeight: selected ? 600 : 400,
                    fontSize: '0.8125rem',
                  }}
                >
                  {item.label}
                </Typography>
                {item.count !== undefined && (
                  <Typography
                    variant="caption"
                    sx={{
                      flexShrink: 0,
                      color: selected ? 'text.secondary' : 'text.disabled',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {item.count}
                  </Typography>
                )}
              </Box>
            )
          })}
        </Box>
      )}
    </Stack>
  )
}
