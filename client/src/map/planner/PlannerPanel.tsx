import { useState } from 'react'
import { Alert, Box, Button, LinearProgress, Switch, Typography } from '@mui/material'
import { hallRouteColor } from '../hall/HallMapLayer'
import CollapsibleMapPanel from '../ui/CollapsibleMapPanel'
import MapSection from '../ui/MapSection'
import MapSwitch from '../ui/MapSwitch'
import type { PlannerSide } from './navigation'
import type { SavedRoute } from './savedRoute'
import PlannerCoefficients from './PlannerCoefficients'
import RouteStatistics from './RouteStatistics'
import StatisticsControls from './StatisticsControls'
import type { MapFavorite } from '../../booths/api'
import type { RouteListStop } from '../ComiketMapLayer'
import type { usePlannerColours } from './usePlannerColours'

export interface RouteSaveError {
  scope: string
  userId: string
  eventId: string
  weekday: string
  route: SavedRoute
  message: string
}

interface Props {
  open: boolean
  onToggle: () => void
  routeEnabled: boolean
  routeDisabled: boolean
  onRouteChange: (enabled: boolean) => void
  routePulsesEnabled: boolean
  onRoutePulsesChange: (enabled: boolean) => void
  routeLoad: 'idle' | 'loading' | 'ready' | 'error'
  routeLoadError: string | null
  onRetryLoad: () => void
  routeSaveErrors: readonly RouteSaveError[]
  onRetrySave: (error: RouteSaveError) => void
  userId?: string
  colours: ReturnType<typeof usePlannerColours>
  side: PlannerSide
  onSideChange: (side: PlannerSide) => void
  calculationDisabled: boolean
  hasRoute: boolean
  onCalculate: () => void
  issue?: string
  stops: readonly RouteListStop[]
  favorites: readonly MapFavorite[]
  favoritesReady: boolean
}

export default function PlannerPanel({ open, onToggle, routeEnabled, routeDisabled, onRouteChange,
  routePulsesEnabled, onRoutePulsesChange,
  routeLoad, routeLoadError, onRetryLoad, routeSaveErrors, onRetrySave, userId, colours, side, onSideChange,
  calculationDisabled, hasRoute, onCalculate, issue, stops, favorites, favoritesReady }: Props) {
  const [statisticsOptions, setStatisticsOptions] = useState({ halls: true, genres: true, colours: true, allFavorites: false })
  const showStatistics = open && favoritesReady && (statisticsOptions.allFavorites || (routeEnabled && routeLoad === 'ready'))
  const color = side === '東' ? hallRouteColor('東')
    : `linear-gradient(90deg, ${hallRouteColor('西')} 50%, ${hallRouteColor('南')} 50%)`
  return <Box sx={{ display: 'flex', flexDirection: 'column', flex: showStatistics ? '0 1 300px' : '0 0 auto',
    minWidth: 0, maxWidth: 300, height: '100%', minHeight: 0, gap: 1,
    '@media (max-width: 700px)': { justifyContent: 'flex-end', minWidth: showStatistics ? 'min(180px, 100%)' : 0 } }}>
    <Box sx={{ display: 'flex', alignItems: 'flex-start', minHeight: 0, flex: '0 1 auto',
      '@media (max-width: 700px)': { alignItems: 'flex-end' } }}>
      <CollapsibleMapPanel id="map-planner-panel" label="planner" open={open} onToggle={onToggle}>
        <Box role="group" aria-labelledby="map-planner-label">
          <Typography id="map-planner-label" variant="body2" sx={{ px: 0.5 }}>planner</Typography>
          <MapSwitch label="route" checked={routeEnabled} disabled={routeDisabled} onChange={onRouteChange} />
          {routeEnabled && <Box>
            <MapSwitch label="脉冲效果" checked={routePulsesEnabled} onChange={onRoutePulsesChange} />
          </Box>}
          {routeEnabled && routeLoad === 'loading' && <LinearProgress aria-label="加载路线" />}
          {routeEnabled && routeLoadError && <Alert severity="warning" action={<Button size="small"
            onClick={onRetryLoad}>重试</Button>}>{routeLoadError}</Alert>}
          {routeSaveErrors.map(error => <Alert key={error.scope} severity="warning" action={<Button size="small"
            onClick={() => onRetrySave(error)}>重试</Button>}>{error.message}（{error.weekday}）</Alert>)}
          <MapSection separated>
            <PlannerCoefficients userId={userId} colours={colours} />
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5 }}>
              <Typography variant="body2" sx={{ fontWeight: side === '東' ? 700 : 400 }}>東</Typography>
              <Switch size="small" checked={side === '西南'}
                onChange={(_, checked) => onSideChange(checked ? '西南' : '東')}
                slotProps={{ input: { role: 'switch', 'aria-label': 'planner：東 / 西南' } }}
                sx={{
                  '& .MuiSwitch-thumb': { background: color },
                  '& .MuiSwitch-track, & .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': {
                    background: color, opacity: 0.35,
                  },
                }} />
              <Typography variant="body2" sx={{ fontWeight: side === '西南' ? 700 : 400 }}>西南</Typography>
            </Box>
            <Button size="small" fullWidth disabled={calculationDisabled} onClick={onCalculate}>
              {hasRoute ? 're-cal route' : 'cal route'}
            </Button>
            {issue !== undefined && <Typography variant="caption" component="div" role="status" color="warning.dark" sx={{ px: 0.5 }}>
              {issue}
            </Typography>}
          </MapSection>
          <MapSection separated>
            <StatisticsControls options={statisticsOptions} onChange={setStatisticsOptions} />
          </MapSection>
        </Box>
      </CollapsibleMapPanel>
    </Box>
    {showStatistics &&
      <RouteStatistics stops={stops} favorites={favorites} ready colours={colours} options={statisticsOptions} />}
  </Box>
}
