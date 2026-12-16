import { useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, Box, Button, LinearProgress, Switch, Typography, useMediaQuery } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'
import { hallRouteColor } from '../hall/HallMapLayer'
import MapAccordion from '../ui/MapAccordion'
import MapPanel from '../ui/MapPanel'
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
  routeList?: ReactNode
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
  onGeneratePlan?: () => void
  generatingPlan?: boolean
  planError?: string | null
  issue?: string
  stops: readonly RouteListStop[]
  favorites: readonly MapFavorite[]
  favoritesReady: boolean
}

function PanelAccordion({ id, controlsId, label, mobile, children, detailsSx }: {
  id: string; controlsId: string; label: string; mobile: boolean; children: ReactNode; detailsSx?: SxProps<Theme>
}) {
  const [expanded, setExpanded] = useState(true)
  return <>
    {!mobile && <Typography id={id} variant="body2" sx={{ px: 0.5, py: 0.5 }}>{label}</Typography>}
    <MapAccordion id={mobile ? id : `${id}-mobile`} controlsId={controlsId} label={label}
      expanded={!mobile || expanded} onChange={setExpanded} hideSummary={!mobile} detailsSx={detailsSx}>
      {children}
    </MapAccordion>
  </>
}

function ColumnToggle({ label, open, onToggle, controlsId }: {
  label: string; open: boolean; onToggle: () => void; controlsId: string
}) {
  return <Button size="small" aria-label={`${open ? '收起' : '展开'} ${label}`}
    aria-expanded={open} aria-controls={controlsId} onClick={onToggle}
    sx={{ minWidth: 24, width: 24, height: 48, mt: 1, p: 0, flexShrink: 0,
      borderRadius: '0 4px 4px 0', bgcolor: 'background.paper', color: 'text.primary',
      boxShadow: 4, pointerEvents: 'auto', '&:hover': { bgcolor: 'action.hover' },
      '@media (max-width: 700px)': { display: 'none' } }}>
    <Box sx={{ width: 8, height: 8, borderTop: '1.5px solid', borderRight: '1.5px solid',
      transform: open ? 'rotate(-135deg)' : 'rotate(45deg)' }} />
  </Button>
}

export default function PlannerPanel({ routeList, routeEnabled, routeDisabled, onRouteChange,
  routePulsesEnabled, onRoutePulsesChange,
  routeLoad, routeLoadError, onRetryLoad, routeSaveErrors, onRetrySave, userId, colours, side, onSideChange,
  calculationDisabled, hasRoute, onCalculate, onGeneratePlan, generatingPlan, planError, issue, stops, favorites, favoritesReady }: Props) {
  const [statisticsOptions, setStatisticsOptions] = useState({ halls: true, genres: true, colours: true, allFavorites: false })
  const [plannerColumnOpen, setPlannerColumnOpen] = useState(true)
  const [routeColumnOpen, setRouteColumnOpen] = useState(true)
  const mobile = useMediaQuery('(max-width: 700px)')
  const showStatistics = favoritesReady && (statisticsOptions.allFavorites || (routeEnabled && routeLoad === 'ready'))
  const color = side === '東' ? hallRouteColor('東')
    : `linear-gradient(90deg, ${hallRouteColor('西')} 50%, ${hallRouteColor('南')} 50%)`
  return <Box sx={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'flex-start', gap: 1,
    width: 'fit-content', maxWidth: '100%', height: '100%', minHeight: 0,
    '@media (max-width: 700px)': { flexDirection: 'column', width: '100%', height: 'auto', maxHeight: '100%',
      overflowY: 'auto', pointerEvents: 'auto' } }}>
    <Box sx={{ display: 'flex', width: plannerColumnOpen ? 240 : 24,
      flex: plannerColumnOpen ? '0 1 240px' : '0 0 24px', minWidth: 0, maxHeight: '100%',
      '@media (max-width: 700px)': { width: '100%', flex: '0 0 auto', maxHeight: 'none' } }}>
    <Box id="map-planner-column" sx={{ display: plannerColumnOpen ? 'flex' : 'none', flexDirection: 'column',
      gap: 1, flex: '1 1 0', minWidth: 0, maxHeight: '100%', overflowY: 'auto', pointerEvents: 'auto',
      '@media (max-width: 700px)': { display: 'flex', maxHeight: 'none', overflow: 'visible' } }}>
    <MapPanel sx={{ width: '100%', p: 1, overflow: 'visible', flexShrink: 0 }}>
      <PanelAccordion id="map-planner-label" controlsId="map-planner-panel" label="planner" mobile={mobile}
        detailsSx={{ p: 0.5 }}>
        <Box role="group" aria-labelledby="map-planner-label">
          <MapSwitch label="route" checked={routeEnabled} disabled={routeDisabled} onChange={onRouteChange} />
          {routeEnabled && <Box>
            <MapSwitch label="route fx" checked={routePulsesEnabled} onChange={onRoutePulsesChange} />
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
            {hasRoute && onGeneratePlan && (
              <Button size="small" fullWidth variant="outlined" disabled={generatingPlan} onClick={onGeneratePlan} sx={{ mt: 0.5 }}>
                {generatingPlan ? '生成中…' : '生成 plan'}
              </Button>
            )}
            {planError && <Typography variant="caption" component="div" role="status" color="error.main" sx={{ px: 0.5, mt: 0.5 }}>
              {planError}
            </Typography>}
            {issue !== undefined && <Typography variant="caption" component="div" role="status" color="warning.dark" sx={{ px: 0.5 }}>
              {issue}
            </Typography>}
          </MapSection>
          <MapSection separated>
            <StatisticsControls options={statisticsOptions} onChange={setStatisticsOptions} />
          </MapSection>
        </Box>
      </PanelAccordion>
    </MapPanel>
    {showStatistics && <MapPanel sx={{ width: '100%', p: 1, overflow: 'visible', flexShrink: 0 }}>
      <PanelAccordion id="map-statistics-panel-label" controlsId="map-statistics-panel" label="统计" mobile={mobile}
        detailsSx={{ p: 0.5 }}>
        <RouteStatistics stops={stops} favorites={favorites} ready colours={colours} options={statisticsOptions} />
      </PanelAccordion>
    </MapPanel>}
    </Box>
    <ColumnToggle label="planner" open={plannerColumnOpen} controlsId="map-planner-column"
      onToggle={() => setPlannerColumnOpen(open => !open)} />
    </Box>
    {routeList && <Box sx={{ display: 'flex', width: routeColumnOpen ? 240 : 24,
      flex: routeColumnOpen ? '0 1 240px' : '0 0 24px', minWidth: 0,
      '@media (max-width: 700px)': { width: '100%', flex: '0 0 auto' } }}>
    <MapPanel id="map-route-column" sx={{ display: routeColumnOpen ? 'block' : 'none', flex: '1 1 0',
      minWidth: 0, p: 1, overflow: 'visible', pointerEvents: 'auto',
      '@media (max-width: 700px)': { display: 'block' } }}>
      <PanelAccordion id="map-route-list-label" controlsId="map-route-list" label="route 列表" mobile={mobile}
        detailsSx={{ p: 0 }}>
        {routeList}
      </PanelAccordion>
    </MapPanel>
    <ColumnToggle label="route 列表" open={routeColumnOpen} controlsId="map-route-column"
      onToggle={() => setRouteColumnOpen(open => !open)} />
    </Box>}
  </Box>
}
