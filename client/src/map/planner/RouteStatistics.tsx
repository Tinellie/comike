import { Alert, Box, Button, Divider, LinearProgress, Typography } from '@mui/material'
import type { MapFavorite } from '../../booths/api'
import type { RouteListStop } from '../ComiketMapLayer'
import { routeStatistics } from './statistics'
import type { StatisticsGroup } from './statistics'
import type { StatisticsOptions } from './StatisticsControls'
import type { usePlannerColours } from './usePlannerColours'
import { useGenreText } from '../../genres/context'
import { hallColor } from '../../locations/hallColors'
import { mapAlertSx } from '../ui/tokens'

interface Props {
  stops: readonly RouteListStop[]
  favorites: readonly MapFavorite[]
  ready: boolean
  colours: ReturnType<typeof usePlannerColours>
  options: StatisticsOptions
}

function Counts({ group, showColours }: { group: StatisticsGroup; showColours: boolean }) {
  if (!showColours) {
    return (
      <Typography variant="caption" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
        {group.total}
      </Typography>
    )
  }
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.625, fontVariantNumeric: 'tabular-nums' }}>
      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
        <Box component="span" title="总数" aria-hidden="true"
          sx={{
            width: 8, height: 8, flexShrink: 0, borderRadius: '50%', bgcolor: 'common.white',
            border: '1px solid', borderColor: 'text.primary',
          }} />
        <Typography variant="caption" aria-label={`总数 ${group.total}`} sx={{ fontWeight: 700 }}>
          {group.total}
        </Typography>
      </Box>
      {group.colours.map(({ colour, count }) => (
        <Box key={colour} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
          <Box component="span" title={colour} aria-label={colour}
            sx={{
              width: 8, height: 8, flexShrink: 0, borderRadius: '50%', bgcolor: colour,
              border: '1px solid rgba(0, 0, 0, 0.14)',
            }} />
          <Typography variant="caption">{count}</Typography>
        </Box>
      ))}
    </Box>
  )
}

function Group({ group, showColours, hallHeading = false, genre = false, nested = false, isFirst = false, isLast = false }: {
  group: StatisticsGroup
  showColours: boolean
  hallHeading?: boolean
  genre?: boolean
  nested?: boolean
  isFirst?: boolean
  isLast?: boolean
}) {
  const genreText = useGenreText(genre)
  const headingColor = hallHeading ? (hallColor(group.label) ?? undefined) : undefined
  return (
    <Box sx={{
      minWidth: 0,
      ...(nested ? {
        pl: 0.875,
        ml: 0.25,
        borderLeft: '2px solid',
        borderLeftColor: 'divider',
        ...(!isLast && {
          borderBottom: '1px solid',
          borderBottomColor: 'divider',
        }),
      } : !isFirst ? {
        pt: 0.625,
        mt: 0.25,
        borderTop: '1px solid',
        borderTopColor: 'divider',
      } : {}),
    }}>
      <Box sx={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 0.5,
        py: genre ? 0.3 : 0.125,
      }}>
        <Typography
          variant={hallHeading ? 'body2' : 'caption'}
          sx={{
            overflowWrap: 'anywhere',
            minWidth: 0,
            fontWeight: hallHeading ? 700 : undefined,
            color: headingColor,
          }}
        >
          {group.genreName ? genreText(group.genreName) : group.label}
        </Typography>
        {!hallHeading && <Counts group={group} showColours={showColours} />}
      </Box>
      {group.children.map((child, index) => (
        <Group
          key={child.key}
          group={child}
          showColours={showColours}
          genre
          nested
          isFirst={index === 0}
          isLast={index === group.children.length - 1}
        />
      ))}
    </Box>
  )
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
  return (
    <Box component="section" aria-label="路线统计" sx={{ display: 'grid', gap: 0.25 }}>
      {ready && hasBooths && showColours && !colourConfig && <LinearProgress aria-label="加载颜色顺序" />}
      {ready && hasBooths && showColours && colourConfig?.error && (
        <Alert severity="warning" sx={mapAlertSx} action={
          <Button size="small" onClick={retry}>重试</Button>
        }>
          {colourConfig.error}
        </Alert>
      )}
      {ready && !hasBooths && <Typography variant="caption" color="text.disabled">—</Typography>}
      {summary?.groups.map((group, index) => (
        <Group key={group.key} group={group} showColours={showColours} isFirst={index === 0} />
      ))}
      {grouped && !!summary?.groups.length && (error || !!result?.groups.length) && <Divider sx={{ my: 0.5 }} />}
      {error && (
        <Alert severity="warning" sx={mapAlertSx} action={showColours && error.startsWith('颜色顺序')
          ? <Button size="small" onClick={retry}>重试</Button> : undefined}>
          {error}
        </Alert>
      )}
      {grouped && result?.groups.map((group, index) => (
        <Group
          key={group.key}
          group={group}
          genre={showGenres && !showHalls}
          hallHeading={showHalls && showGenres}
          showColours={showColours}
          isFirst={index === 0}
          isLast={index === result.groups.length - 1}
        />
      ))}
    </Box>
  )
}
