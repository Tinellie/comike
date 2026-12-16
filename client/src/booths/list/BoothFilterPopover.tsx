import { Button, Checkbox, Chip, FormControlLabel, Popover, Stack, Typography } from '@mui/material'
import type { BoothOptions } from '../api'
import type { BoothFilterKind } from './types'

export interface BoothFilterPopoverProps {
  anchor: HTMLElement | null
  kind: BoothFilterKind
  options: BoothOptions
  availableColours: string[]
  days: string[] | null
  halls: string[] | null
  genres: (string | null)[] | null
  colours: (string | null)[] | null
  genreText: (genre: string) => string
  onDaysChange: (values: string[] | null) => void
  onHallsChange: (values: string[] | null) => void
  onGenresChange: (values: (string | null)[] | null) => void
  onColoursChange: (values: (string | null)[] | null) => void
  onClose: () => void
}

function toggleOption<T extends string | null>(
  value: T,
  selected: T[] | null,
  all: T[],
  update: (values: T[] | null) => void,
) {
  const current = selected ?? all
  const next = current.includes(value) ? current.filter(item => item !== value) : [...current, value]
  update(next.length === all.length ? null : next)
}

export default function BoothFilterPopover({
  anchor, kind, options, availableColours, days, halls, genres, colours, genreText,
  onDaysChange, onHallsChange, onGenresChange, onColoursChange, onClose,
}: BoothFilterPopoverProps) {
  const allColours: (string | null)[] = [...availableColours, null]
  const allWeekdays = options.days.map(day => day.weekday)

  const handleReset = () => {
    if (kind === 'genre') {
      if (genres !== null) onGenresChange(null)
    } else if (kind === 'colour') {
      if (colours !== null) onColoursChange(null)
    } else {
      if (days !== null) onDaysChange(null)
      if (halls !== null) onHallsChange(null)
    }
  }

  return <Popover
    open={Boolean(anchor)}
    anchorEl={anchor}
    onClose={onClose}
    anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
  >
    <Stack spacing={0.75} sx={{
      p: 1.5, width: 480, maxWidth: 'calc(100vw - 32px)', boxSizing: 'border-box',
      maxHeight: '75vh', overflowY: 'auto',
      '& .MuiFormControlLabel-root': { m: 0 },
      '& .MuiFormControlLabel-label': { fontSize: 14, whiteSpace: 'nowrap' },
      '& .MuiCheckbox-root': { p: 0.5 },
      '& .MuiCheckbox-root svg': { fontSize: 20 },
    }}>
      {kind === 'location' && <>
        <Typography variant="subtitle2">日期</Typography>
        <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 1, rowGap: 0 }}>
          <FormControlLabel
            label="全选日期"
            control={<Checkbox
              checked={days === null}
              indeterminate={days !== null && days.length > 0}
              onChange={() => onDaysChange(days === null ? [] : null)}
            />}
          />
          {options.days.map(day => <FormControlLabel
            key={day.weekday}
            label={`${day.label}(${day.weekday})`}
            control={<Checkbox
              checked={days === null || days.includes(day.weekday)}
              onChange={() => toggleOption(day.weekday, days, allWeekdays, onDaysChange)}
            />}
          />)}
        </Stack>
        <Typography variant="subtitle2">场馆</Typography>
        <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 1, rowGap: 0 }}>
          <FormControlLabel
            label="全选场馆"
            control={<Checkbox
              checked={halls === null}
              indeterminate={halls !== null && halls.length > 0}
              onChange={() => onHallsChange(halls === null ? [] : null)}
            />}
          />
          {options.halls.map(hall => <FormControlLabel
            key={hall}
            label={hall}
            control={<Checkbox
              checked={halls === null || halls.includes(hall)}
              onChange={() => toggleOption(hall, halls, options.halls, onHallsChange)}
            />}
          />)}
        </Stack>
      </>}

      {kind === 'genre' && <>
        <Typography variant="subtitle2">类别</Typography>
        <Stack direction="row" sx={{
          flexWrap: 'wrap', columnGap: 1, rowGap: 0,
          '& .MuiFormControlLabel-label': { whiteSpace: 'normal', overflowWrap: 'anywhere' },
          '& .MuiFormControlLabel-root': { maxWidth: '100%' },
        }}>
          <FormControlLabel
            label="全选类别"
            control={<Checkbox
              checked={genres === null}
              indeterminate={genres !== null && genres.length > 0}
              onChange={() => onGenresChange(genres === null ? [] : null)}
            />}
          />
          {options.genres.map(genre => <FormControlLabel
            key={JSON.stringify(genre)}
            label={genre === null ? '未分类' : genre ? genreText(genre) : '未分类（空文本）'}
            control={<Checkbox
              checked={genres === null || genres.includes(genre)}
              onChange={() => toggleOption(genre, genres, options.genres, onGenresChange)}
            />}
          />)}
        </Stack>
      </>}

      {kind === 'colour' && <>
        <Typography variant="subtitle2">收藏颜色</Typography>
        <FormControlLabel
          label="全选颜色"
          control={<Checkbox
            checked={colours === null}
            indeterminate={colours !== null && colours.length > 0}
            onChange={() => onColoursChange(colours === null ? [] : null)}
          />}
        />
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
          {availableColours.map(colour => <FormControlLabel
            key={colour}
            label={<Chip size="small" label={colour} sx={theme => ({ bgcolor: colour, color: theme.palette.getContrastText(colour) })} />}
            control={<Checkbox
              slotProps={{ input: { 'aria-label': `颜色 ${colour}` } }}
              checked={colours === null || colours.includes(colour)}
              onChange={() => toggleOption(colour, colours, allColours, onColoursChange)}
            />}
          />)}
        </Stack>
        <FormControlLabel
          label="未收藏"
          control={<Checkbox
            checked={colours === null || colours.includes(null)}
            onChange={() => toggleOption(null, colours, allColours, onColoursChange)}
          />}
        />
      </>}

      <Stack direction="row" sx={{ justifyContent: 'flex-end', gap: 1 }}>
        <Button size="small" onClick={handleReset}>重置筛选</Button>
        <Button size="small" variant="contained" onClick={onClose}>完成</Button>
      </Stack>
    </Stack>
  </Popover>
}
