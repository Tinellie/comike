import { Alert, Box, Button, Divider, LinearProgress, Typography } from '@mui/material'
import type { MapFavorite } from '../../booths/api'
import type { RouteListStop } from '../ComiketMapLayer'
import MapPanel from '../ui/MapPanel'
import { routeStatistics } from './statistics'
import type { StatisticsGroup } from './statistics'
import type { StatisticsOptions } from './StatisticsControls'
import type { usePlannerColours } from './usePlannerColours'
import { useGenreText } from '../../genres/context'

interface Props {
  stops: readonly RouteListStop[]
  favorites: readonly MapFavorite[]
  ready: boolean
  colours: ReturnType<typeof usePlannerColours>
  options: StatisticsOptions
}

function Counts({ group, showColours }: { group: StatisticsGroup; showColours: boolean }) {
  if (!showColours) return <Typography variant="caption">{group.total}</Typography>
  return <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
      <Box component="span" title="总数" aria-hidden="true"
        sx={{ width: 9, height: 9, flexShrink: 0, borderRadius: '50%', bgcolor: 'common.white',
          border: '1px solid', borderColor: 'common.black' }} />
      <Typography variant="caption" aria-label={`总数 ${group.total}`} sx={{ fontWeight: 700 }}>{group.total}</Typography>
    </Box>
    {group.colours.map(({ colour, count }) => <Box key={colour}
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
      <Box component="span" title={colour} aria-label={colour}
        sx={{ width: 9, height: 9, flexShrink: 0, borderRadius: '50%', bgcolor: colour,
          border: '1px solid', borderColor: 'divider' }} />
      <Typography variant="caption">{count}</Typography>
    </Box>)}
  </Box>
}

function Group({ group, showColours, hallHeading = false, genre = false, nested = false }: {
  group: StatisticsGroup; showColours: boolean; hallHeading?: boolean; genre?: boolean; nested?: boolean
}) {
  const genreText = useGenreText(genre)
  return <Box sx={{ minWidth: 0, pl: nested ? 1 : 0, mt: nested ? 0.5 : 0 }}>
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 0.5,
      ...(genre && { border: '1px solid', borderColor: 'divider', borderRadius: 1, px: 0.75, py: 0.25 }) }}>
      <Typography variant={hallHeading ? 'body2' : 'caption'}
        sx={{ overflowWrap: 'anywhere', minWidth: 0, fontWeight: hallHeading ? 700 : undefined }}>{group.genreName ? genreText(group.genreName) : group.label}</Typography>
      {!hallHeading && <Counts group={group} showColours={showColours} />}
    </Box>
    {group.children.map(child => <Group key={child.key} group={child} showColours={showColours} genre nested />)}
  </Box>
}

export default function RouteStatistics({ stops, favorites, ready, colours, options }: Props) {
  const { halls: showHalls, genres: showGenres, colours: showColours } = options
  const hasBooths = options.allFavorites ? favorites.length > 0 : stops.some(stop => stop.kind === 'booth')
  const { colourConfig, retry } = colours
  const result = ready && hasBooths && (!showColours || (colourConfig && !colourConfig.error))
    ? routeStatistics(stops, favorites, colourConfig?.colours ?? [], options)
    : null
  const grouped = showHalls || showGenres
  const summary = result && grouped
    ? routeStatistics(stops, favorites, colourConfig?.colours ?? [],
      { halls: false, genres: false, colours: showColours, allFavorites: options.allFavorites })
    : result
  const error = summary?.error ?? result?.error
  return <MapPanel component="section" aria-label="路线统计" sx={{
    width: '100%', minWidth: 0, minHeight: 0, maxHeight: '45%', flex: '0 1 auto',
    mt: 'auto', p: 1.5, display: 'grid', gap: 0.5, pointerEvents: 'auto',
    '@media (max-width: 700px)': { mt: 0 },
  }}>
    {ready && hasBooths && showColours && !colourConfig && <LinearProgress aria-label="加载颜色顺序" />}
    {ready && hasBooths && showColours && colourConfig?.error && <Alert severity="warning"
      action={<Button size="small" onClick={retry}>重试</Button>}>{colourConfig.error}</Alert>}
    {ready && !hasBooths && <Typography variant="caption">—</Typography>}
    {summary?.groups.map(group => <Group key={group.key} group={group} showColours={showColours} />)}
    {grouped && !!summary?.groups.length && (error || !!result?.groups.length) && <Divider sx={{ my: 0.5 }} />}
    {error && <Alert severity="warning" action={showColours && error.startsWith('颜色顺序')
      ? <Button size="small" onClick={retry}>重试</Button> : undefined}>{error}</Alert>}
    {grouped && result?.groups.map(group => <Group key={group.key} group={group} genre={showGenres && !showHalls}
      hallHeading={showHalls && showGenres} showColours={showColours} />)}
  </MapPanel>
}
