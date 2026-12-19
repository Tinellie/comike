import { useMemo, useState } from 'react'
import { Button, Stack, Typography } from '@mui/material'
import type { BoothGenreOption } from '../../api'
import type { DayOption } from '../../../locations/DaySlider'
import GenrePicker from '../../../genres/GenrePicker'
import type { GenrePickerItem } from '../../../genres/GenrePicker'

export interface GenreFilterPanelProps {
  genreOptions: readonly (string | null)[]
  genreItems?: readonly BoothGenreOption[]
  genres: (string | null)[] | null
  days: string[] | null
  daysOptions: readonly DayOption[]
  open: boolean
  genreText: (genre: string) => string
  onGenresChange: (values: (string | null)[] | null) => void
}

function displayGenre(genre: string | null, genreText: (genre: string) => string): string {
  if (genre === null || !genre.trim()) return '未分类'
  return genreText(genre)
}

function toId(genre: string | null): string {
  return genre === null ? '__null__' : genre
}

function fromId(id: string): string | null {
  return id === '__null__' ? null : id
}

export default function GenreFilterPanel({
  genreOptions,
  genreItems,
  genres,
  days,
  daysOptions,
  open,
  genreText,
  onGenresChange,
}: GenreFilterPanelProps) {
  const [showOtherDays, setShowOtherDays] = useState(false)
  const hasDayFilter = Boolean(days && days.length > 0)

  const dayLabelText = useMemo(() => {
    if (!days || days.length === 0) return ''
    return days
      .map(weekday => daysOptions.find(option => option.weekday === weekday)?.label ?? weekday)
      .join(' / ')
  }, [days, daysOptions])

  const normalizedItems = useMemo<readonly BoothGenreOption[]>(() => {
    if (genreItems && genreItems.length > 0) return genreItems
    return genreOptions.map(genre => ({
      key: `-1::${genre === null ? '-1:' : `${genre.length}:${genre}`}`,
      name: genre,
      code: null,
      color: '#607d8b',
      days: [],
      dayCounts: {},
      totalCount: 0,
    }))
  }, [genreItems, genreOptions])

  const selectedIdSet = useMemo(
    () => (genres === null ? null : new Set(genres.map(toId))),
    [genres],
  )

  const { pickerItems, hiddenCount } = useMemo(() => {
    const activeDayItems: GenrePickerItem[] = []
    const otherDayItems: GenrePickerItem[] = []

    for (const item of normalizedItems) {
      const id = toId(item.name)
      const label = displayGenre(item.name, genreText)
      if (!hasDayFilter || !days) {
        activeDayItems.push({
          id,
          iconKey: item.key,
          label,
          rawName: item.name,
          code: item.code,
          color: item.color,
          count: item.totalCount > 0 ? item.totalCount : undefined,
        })
        continue
      }

      const dayCount = days.reduce((sum, weekday) => sum + (item.dayCounts[weekday] ?? 0), 0)
      if (dayCount > 0) {
        activeDayItems.push({
          id,
          iconKey: item.key,
          label,
          rawName: item.name,
          code: item.code,
          color: item.color,
          count: dayCount,
        })
      } else {
        otherDayItems.push({
          id,
          iconKey: item.key,
          label,
          rawName: item.name,
          code: item.code,
          color: item.color,
          count: 0,
          muted: true,
        })
      }
    }

    if (!hasDayFilter || showOtherDays) {
      return {
        pickerItems: [...activeDayItems, ...otherDayItems],
        hiddenCount: 0,
      }
    }

    const keptSelectedOthers = selectedIdSet
      ? otherDayItems.filter(item => selectedIdSet.has(item.id))
      : []

    return {
      pickerItems: [...activeDayItems, ...keptSelectedOthers],
      hiddenCount: otherDayItems.length - keptSelectedOthers.length,
    }
  }, [days, genreText, hasDayFilter, normalizedItems, selectedIdSet, showOtherDays])

  const selectedIds = useMemo(
    () => (genres === null ? null : genres.map(toId)),
    [genres],
  )

  function handleToggle(item: GenrePickerItem) {
    const value = fromId(item.id)
    const current = genres ?? [...genreOptions]
    const next = current.includes(value)
      ? current.filter(existing => existing !== value)
      : [...current, value]
    onGenresChange(next.length === genreOptions.length ? null : next)
  }

  return (
    <GenrePicker
      items={pickerItems}
      selectedIds={selectedIds}
      active={open}
      onToggle={handleToggle}
      onSelectAll={() => onGenresChange(null)}
      onClearAll={() => onGenresChange([])}
      headerSlot={hasDayFilter && (hiddenCount > 0 || showOtherDays) ? (
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="caption" color="text.secondary">
            {showOtherDays ? `已显示全部日期类别（含非 ${dayLabelText}）` : `仅显示 ${dayLabelText} 类别`}
          </Typography>
          <Button
            size="small"
            onClick={() => setShowOtherDays(value => !value)}
            sx={{ py: 0, minHeight: 22, fontSize: '0.75rem' }}
          >
            {showOtherDays ? '仅看当天' : `显示其他天 (+${hiddenCount})`}
          </Button>
        </Stack>
      ) : undefined}
    />
  )
}
