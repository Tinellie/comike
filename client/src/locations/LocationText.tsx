import { Box } from '@mui/material'
import { locationLabel } from '../booths/api'
import type { BoothSummary } from '../booths/api'
import { useLocationSettings } from './context'
import { islandSegments } from './romanization'

type Location = Pick<BoothSummary, 'hall' | 'island_code' | 'booth_number' | 'booth_suffix'>

export default function LocationText({ location }: { location: Location }) {
  const { annotateKana } = useLocationSettings()
  const segments = annotateKana ? islandSegments(location.island_code) : []
  return <Box component="span" aria-label={locationLabel(location)} sx={{
    display: 'inline',
    '& ruby': { display: 'inline', position: 'relative' },
    '& rp': { display: 'none' },
    '& rt': {
      display: 'block', position: 'absolute', bottom: '100%', left: '50%', transform: 'translateX(-50%)',
      fontSize: '0.55em', lineHeight: 1, fontFamily: 'Arial, sans-serif', whiteSpace: 'nowrap', userSelect: 'none',
      pointerEvents: 'none',
    },
  }}>
    {location.hall}
    {annotateKana ? segments.map(({ text, reading }, index) => reading
      ? <ruby key={index} lang="ja">{text}<rp aria-hidden="true">(</rp><rt aria-hidden="true">{reading}</rt><rp aria-hidden="true">)</rp></ruby>
      : text) : location.island_code}
    {location.booth_number}{location.booth_suffix ?? ''}
  </Box>
}
