import { Alert, Box, Button, LinearProgress, Switch, Typography } from '@mui/material'
import { hallRouteColor } from '../hall/HallMapLayer'
import CollapsibleMapPanel from '../ui/CollapsibleMapPanel'
import MapSection from '../ui/MapSection'
import MapSwitch from '../ui/MapSwitch'
import type { PlannerSide } from './navigation'
import type { SavedRoute } from './savedRoute'
import PlannerCoefficients from './PlannerCoefficients'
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
}

export default function PlannerPanel({ open, onToggle, routeEnabled, routeDisabled, onRouteChange,
  routeLoad, routeLoadError, onRetryLoad, routeSaveErrors, onRetrySave, userId, colours, side, onSideChange,
  calculationDisabled, hasRoute, onCalculate, issue }: Props) {
  const color = side === '東' ? hallRouteColor('東')
    : `linear-gradient(90deg, ${hallRouteColor('西')} 50%, ${hallRouteColor('南')} 50%)`
  return <CollapsibleMapPanel id="map-planner-panel" label="planner" open={open} onToggle={onToggle}>
    <Box role="group" aria-labelledby="map-planner-label">
      <Typography id="map-planner-label" variant="body2" sx={{ px: 0.5 }}>planner</Typography>
      <MapSwitch label="route" checked={routeEnabled} disabled={routeDisabled} onChange={onRouteChange} />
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
    </Box>
  </CollapsibleMapPanel>
}
