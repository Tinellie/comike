import { useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, Box, Button, Collapse, Divider, IconButton, LinearProgress, SvgIcon, Tab, Tabs, Tooltip, useMediaQuery } from '@mui/material'
import type { SxProps, Theme } from '@mui/material'
import MapAccordion from '../ui/MapAccordion'
import MapPanel from '../ui/MapPanel'
import MapPanelHeader from '../ui/MapPanelHeader'
import MapSection from '../ui/MapSection'
import MapSwitch from '../ui/MapSwitch'
import { PanelCollapseButton, PanelExpandButton } from '../ui/PanelCollapseButton'
import { MAP_PANEL_PADDING, mapAlertSx, mapCollapsibleBodySx, mapTooltipProps } from '../ui/tokens'
import PlannerSideToggle from './PlannerSideToggle'
import type { PlannerSide } from './navigation'
import type { SavedRoute } from './savedRoute'
import PlannerCoefficients from './PlannerCoefficients'
import RouteStatistics from './RouteStatistics'
import StatisticsControls from './StatisticsControls'
import type { MapFavorite } from '../../booths/api'
import type { RouteListStop } from '../ComiketMapLayer'
import type { usePlannerColours } from './usePlannerColours'

function TuneIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M3 17v2h6v-2zM3 5v2h10V5zm10 16v-2h8v-2h-8v-2h-2v6zM7 9v2H3v2h4v2h2V9zm14 4v-2H11v2zm-6-4h2V7h4V5h-4V3h-2z" />
    </SvgIcon>
  )
}

function ExpandMoreIcon() {
  return (
    <SvgIcon sx={{ fontSize: 20 }} viewBox="0 0 24 24">
      <path d="M16.59 8.59 12 13.17 7.41 8.59 6 10l6 6 6-6z" />
    </SvgIcon>
  )
}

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
  mobileRouteList?: ReactNode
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
  onSyncRoute?: () => void
  onCalculate: () => void
  onGeneratePlan?: () => void
  generatingPlan?: boolean
  planError?: string | null
  issue?: string
  stops: readonly RouteListStop[]
  favorites: readonly MapFavorite[]
  favoritesReady: boolean
  onMobileClose?: () => void
}

function PanelAccordion({ id, controlsId, label, mobile, headerAction, children, detailsSx }: {
  id: string; controlsId: string; label: string; mobile: boolean; headerAction?: ReactNode; children: ReactNode; detailsSx?: SxProps<Theme>
}) {
  const [expanded, setExpanded] = useState(true)
  return <>
    {!mobile && <MapPanelHeader id={id} title={label} action={headerAction} />}
    <MapAccordion id={mobile ? id : `${id}-mobile`} controlsId={controlsId} label={label}
      expanded={!mobile || expanded} onChange={setExpanded} hideSummary={!mobile} detailsSx={detailsSx}>
      {children}
    </MapAccordion>
  </>
}

export default function PlannerPanel({
  routeList, mobileRouteList, routeEnabled, routeDisabled, onRouteChange,
  routePulsesEnabled, onRoutePulsesChange,
  routeLoad, routeLoadError, onRetryLoad, routeSaveErrors, onRetrySave, userId, colours, side, onSideChange,
  calculationDisabled, hasRoute, onSyncRoute, onCalculate, onGeneratePlan, generatingPlan, planError, issue, stops, favorites, favoritesReady, onMobileClose,
}: Props) {
  const [statisticsOptions, setStatisticsOptions] = useState({ halls: true, genres: true, colours: true, allFavorites: false })
  const [statisticsControlsOpen, setStatisticsControlsOpen] = useState(false)
  const [plannerColumnOpen, setPlannerColumnOpen] = useState(true)
  const [routeColumnOpen, setRouteColumnOpen] = useState(true)
  const [mobileTab, setMobileTab] = useState<'list' | 'plan' | 'stats'>('list')
  const mobile = useMediaQuery('(max-width: 700px)')
  const activeMobileList = mobileRouteList ?? routeList
  const showStatistics = favoritesReady && (statisticsControlsOpen || statisticsOptions.allFavorites || (routeEnabled && routeLoad === 'ready'))
  const resolvedMobileTab: 'list' | 'plan' | 'stats' = mobileTab === 'list' && !activeMobileList
    ? 'plan'
    : mobileTab === 'stats' && !showStatistics
      ? 'plan'
      : mobileTab

  const statsToggleButton = (
    <Tooltip title="统计维度" {...mapTooltipProps('right')}>
      <IconButton
        size="small"
        color={statisticsControlsOpen ? 'primary' : 'default'}
        aria-label="统计维度"
        aria-expanded={statisticsControlsOpen}
        onClick={() => setStatisticsControlsOpen(open => !open)}
        sx={{ p: 0.25 }}
      >
        <TuneIcon />
      </IconButton>
    </Tooltip>
  )

  const plannerBody = (
    <Box role="group" aria-labelledby="map-planner-label" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <MapSwitch label="显示路线" checked={routeEnabled} disabled={routeDisabled} onChange={onRouteChange} />
      {routeEnabled && (
        <MapSwitch label="动态指引" checked={routePulsesEnabled} onChange={onRoutePulsesChange} />
      )}
      {routeEnabled && routeLoad === 'loading' && <LinearProgress aria-label="加载路线" />}
      {routeEnabled && routeLoadError && (
        <Alert severity="warning" sx={mapAlertSx} action={
          <Button size="small" onClick={onRetryLoad}>重试</Button>
        }>
          {routeLoadError}
        </Alert>
      )}
      {routeSaveErrors.map(error => (
        <Alert key={error.scope} severity="warning" sx={mapAlertSx} action={
          <Button size="small" onClick={() => onRetrySave(error)}>重试</Button>
        }>
          {error.message}（{error.weekday}）
        </Alert>
      ))}

      <MapSection separated>
        <PlannerCoefficients userId={userId} colours={colours} />
        <PlannerSideToggle side={side} onChange={onSideChange} />

        {hasRoute && onSyncRoute && (
          <Button
            size="small"
            fullWidth
            variant={routeLoad === 'error' ? 'contained' : 'outlined'}
            disabled={calculationDisabled}
            onClick={onSyncRoute}
            sx={{ mt: 0.25 }}
          >
            更新路线
          </Button>
        )}

        <Button
          size="small"
          fullWidth
          variant={hasRoute && (onGeneratePlan || onSyncRoute) ? 'outlined' : 'contained'}
          disabled={calculationDisabled}
          onClick={onCalculate}
          sx={{ mt: hasRoute && onSyncRoute ? 0 : 0.25 }}
        >
          生成路线
        </Button>

        {hasRoute && onGeneratePlan && (
          <Button
            size="small"
            fullWidth
            variant="contained"
            disabled={generatingPlan}
            onClick={onGeneratePlan}
          >
            {generatingPlan ? '生成中…' : '生成计划'}
          </Button>
        )}

        {planError && (
          <Box component="div" role="status" sx={{ px: 0.5, fontSize: '0.75rem', color: 'error.main' }}>
            {planError}
          </Box>
        )}
        {issue !== undefined && (
          <Box component="div" role="status" sx={{ px: 0.5, fontSize: '0.75rem', color: 'warning.dark' }}>
            {issue}
          </Box>
        )}
      </MapSection>
    </Box>
  )

  if (mobile) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        <Box sx={{
          display: 'flex',
          alignItems: 'center',
          flexShrink: 0,
          borderBottom: '1px solid',
          borderColor: 'divider',
          pr: 0.5,
        }}>
          <Tabs
            value={resolvedMobileTab}
            onChange={(_, next: 'list' | 'plan' | 'stats') => setMobileTab(next)}
            variant="fullWidth"
            sx={{
              flex: 1,
              minHeight: 36,
              '& .MuiTab-root': { minHeight: 36, py: 0.25, textTransform: 'none', fontSize: '0.8125rem' },
            }}
          >
            {activeMobileList && <Tab value="list" label="路线顺序" />}
            <Tab value="plan" label="规划" />
            {showStatistics && <Tab value="stats" label="统计" />}
          </Tabs>
          {onMobileClose && (
            <IconButton size="small" aria-label="收起路线面板" onClick={onMobileClose} sx={{ p: 0.5, flexShrink: 0 }}>
              <ExpandMoreIcon />
            </IconButton>
          )}
        </Box>

        <Box sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          px: resolvedMobileTab === 'list' && mobileRouteList ? 0 : 1.25,
          py: resolvedMobileTab === 'list' && mobileRouteList ? 0 : 0.75,
        }}>
          {resolvedMobileTab === 'list' && activeMobileList}
          {resolvedMobileTab === 'plan' && plannerBody}
          {resolvedMobileTab === 'stats' && showStatistics && <>
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 0.25 }}>
              {statsToggleButton}
            </Box>
            <Collapse in={statisticsControlsOpen}>
              <Box sx={mapCollapsibleBodySx}>
                <StatisticsControls options={statisticsOptions} onChange={setStatisticsOptions} />
              </Box>
              <Divider sx={{ my: 0.75 }} />
            </Collapse>
            <RouteStatistics stops={stops} favorites={favorites} ready colours={colours} options={statisticsOptions} />
          </>}
        </Box>
      </Box>
    )
  }

  return (
    <Box sx={{
      display: 'flex', flexDirection: 'row-reverse', alignItems: 'flex-start', gap: 1,
      width: 'fit-content', maxWidth: '100%', height: '100%', minHeight: 0,
      '@media (max-width: 700px)': {
        flexDirection: 'column', width: '100%', height: 'auto', maxHeight: '100%',
        overflowY: 'auto', pointerEvents: 'auto',
      },
    }}>
      <Box sx={{
        display: 'flex', alignItems: 'flex-start',
        width: plannerColumnOpen ? 240 : 'auto',
        flex: plannerColumnOpen ? '0 1 240px' : '0 0 auto', minWidth: 0, maxHeight: '100%',
        '@media (max-width: 700px)': { width: '100%', flex: '0 0 auto', maxHeight: 'none' },
      }}>
        {!plannerColumnOpen && (
          <PanelExpandButton
            side="left"
            label="路线规划"
            controlsId="map-planner-column"
            onClick={() => setPlannerColumnOpen(true)}
          />
        )}
        <Box id="map-planner-column" sx={{
          display: plannerColumnOpen ? 'flex' : 'none', flexDirection: 'column',
          gap: 1, flex: '1 1 0', minWidth: 0, maxHeight: '100%', overflowY: 'auto', pointerEvents: 'auto',
          '@media (max-width: 700px)': { display: 'flex', maxHeight: 'none', overflow: 'visible' },
        }}>
          <MapPanel sx={{ width: '100%', p: MAP_PANEL_PADDING, overflow: 'visible', flexShrink: 0 }}>
            <PanelAccordion
              id="map-planner-label"
              controlsId="map-planner-panel"
              label="路线规划"
              mobile={mobile}
              headerAction={
                <PanelCollapseButton
                  side="left"
                  label="路线规划"
                  controlsId="map-planner-column"
                  onClick={() => setPlannerColumnOpen(false)}
                />
              }
              detailsSx={{ p: 0.25, pt: 0.5 }}
            >
              {plannerBody}
            </PanelAccordion>
          </MapPanel>

          {showStatistics && (
            <MapPanel sx={{ width: '100%', p: MAP_PANEL_PADDING, overflow: 'visible', flexShrink: 0 }}>
              <PanelAccordion
                id="map-statistics-panel-label"
                controlsId="map-statistics-panel"
                label="统计"
                mobile={mobile}
                headerAction={statsToggleButton}
                detailsSx={{ p: 0.25, pt: 0.5 }}
              >
                {mobile && (
                  <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 0.25 }}>
                    {statsToggleButton}
                  </Box>
                )}
                <Collapse in={statisticsControlsOpen}>
                  <Box sx={mapCollapsibleBodySx}>
                    <StatisticsControls options={statisticsOptions} onChange={setStatisticsOptions} />
                  </Box>
                  <Divider sx={{ my: 0.75 }} />
                </Collapse>
                <RouteStatistics stops={stops} favorites={favorites} ready colours={colours} options={statisticsOptions} />
              </PanelAccordion>
            </MapPanel>
          )}
        </Box>
      </Box>

      {routeList && (
        <Box sx={{
          display: 'flex', alignItems: 'flex-start',
          width: routeColumnOpen ? 240 : 'auto',
          flex: routeColumnOpen ? '0 1 240px' : '0 0 auto', minWidth: 0,
          '@media (max-width: 700px)': { width: '100%', flex: '0 0 auto' },
        }}>
          {!routeColumnOpen && (
            <PanelExpandButton
              side="left"
              label="路线顺序"
              controlsId="map-route-column"
              onClick={() => setRouteColumnOpen(true)}
            />
          )}
          <MapPanel id="map-route-column" sx={{
            display: routeColumnOpen ? 'block' : 'none', flex: '1 1 0',
            minWidth: 0, p: MAP_PANEL_PADDING, overflow: 'visible', pointerEvents: 'auto',
            '@media (max-width: 700px)': { display: 'block' },
          }}>
            <PanelAccordion
              id="map-route-list-label"
              controlsId="map-route-list"
              label="路线顺序"
              mobile={mobile}
              headerAction={
                <PanelCollapseButton
                  side="left"
                  label="路线顺序"
                  controlsId="map-route-column"
                  onClick={() => setRouteColumnOpen(false)}
                />
              }
              detailsSx={{ p: 0 }}
            >
              {routeList}
            </PanelAccordion>
          </MapPanel>
        </Box>
      )}
    </Box>
  )
}
