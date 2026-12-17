import { Box, Tab, Tabs } from '@mui/material'
import type { BoothOptions } from '../../api'
import type { BoothFilterKind } from '../types'
import ColourFilterPanel from './ColourFilterPanel'
import FilterSurface from './FilterSurface'
import GenreFilterPanel from './GenreFilterPanel'
import LocationFilterPanel from './LocationFilterPanel'

export interface BoothFilterDialogProps {
  anchor: HTMLElement | null
  kind: BoothFilterKind
  isLoggedIn: boolean
  options: BoothOptions
  availableColours: readonly string[]
  days: string[] | null
  halls: string[] | null
  genres: (string | null)[] | null
  colours: (string | null)[] | null
  genreText: (genre: string) => string
  onKindChange: (kind: BoothFilterKind) => void
  onDaysChange: (values: string[] | null) => void
  onHallsChange: (values: string[] | null) => void
  onGenresChange: (values: (string | null)[] | null) => void
  onColoursChange: (values: (string | null)[] | null) => void
  onClose: () => void
}

function TabLabel({ label, active }: { label: string; active: boolean }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
      {label}
      {active && <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'primary.main' }} />}
    </Box>
  )
}

export default function BoothFilterDialog({
  anchor,
  kind,
  isLoggedIn,
  options,
  availableColours,
  days,
  halls,
  genres,
  colours,
  genreText,
  onKindChange,
  onDaysChange,
  onHallsChange,
  onGenresChange,
  onColoursChange,
  onClose,
}: BoothFilterDialogProps) {
  const locationActive = days !== null || halls !== null
  const genreActive = genres !== null
  const colourActive = colours !== null && availableColours.some(colour => !colours.includes(colour))

  const activeKind: BoothFilterKind = !isLoggedIn && kind === 'colour' ? 'location' : kind
  const canReset = activeKind === 'location'
    ? locationActive
    : activeKind === 'genre'
      ? genreActive
      : colourActive

  function handleReset() {
    if (activeKind === 'location') {
      if (days !== null) onDaysChange(null)
      if (halls !== null) onHallsChange(null)
    } else if (activeKind === 'genre') {
      if (genres !== null) onGenresChange(null)
    } else if (colours !== null) {
      onColoursChange(null)
    }
  }

  return (
    <FilterSurface
      open={Boolean(anchor)}
      anchor={anchor}
      canReset={canReset}
      onReset={handleReset}
      onClose={onClose}
      header={
        <Tabs
          value={activeKind}
          onChange={(_, next: BoothFilterKind) => onKindChange(next)}
          sx={{ minHeight: 40, '& .MuiTab-root': { minHeight: 40, py: 0.5, px: 1.5, textTransform: 'none', minWidth: 72 } }}
        >
          {isLoggedIn && <Tab value="colour" label={<TabLabel label="颜色" active={colourActive} />} />}
          <Tab value="location" label={<TabLabel label="位置" active={locationActive} />} />
          <Tab value="genre" label={<TabLabel label="类别" active={genreActive} />} />
        </Tabs>
      }
    >
      {activeKind === 'location' && (
        <LocationFilterPanel
          daysOptions={options.days}
          hallOptions={options.halls}
          days={days}
          halls={halls}
          onDaysChange={onDaysChange}
          onHallsChange={onHallsChange}
        />
      )}

      {activeKind === 'genre' && (
        <GenreFilterPanel
          genreOptions={options.genres}
          genreItems={options.genreItems}
          genres={genres}
          days={days}
          daysOptions={options.days}
          open={Boolean(anchor)}
          genreText={genreText}
          onGenresChange={onGenresChange}
        />
      )}

      {activeKind === 'colour' && isLoggedIn && (
        <ColourFilterPanel
          availableColours={availableColours}
          colours={colours}
          onColoursChange={onColoursChange}
        />
      )}
    </FilterSurface>
  )
}
