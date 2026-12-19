import type { ReactNode } from 'react'
import { Box, Button, SvgIcon, useMediaQuery } from '@mui/material'
import { mapPillSx, mapSurfaceSx } from '../ui/tokens'

function RouteIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M19 15.18V7c0-2.21-1.79-4-4-4s-4 1.79-4 4v10c0 1.1-.9 2-2 2s-2-.9-2-2V8.82C8.16 8.4 9 7.3 9 6c0-1.66-1.34-3-3-3S3 4.34 3 6c0 1.3.84 2.4 2 2.82V17c0 2.21 1.79 4 4 4s4-1.79 4-4V7c0-1.1.9-2 2-2s2 .9 2 2v8.18c-1.16.41-2 1.51-2 2.82 0 1.66 1.34 3 3 3s3-1.34 3-3c0-1.3-.84-2.4-2-2.82z" />
    </SvgIcon>
  )
}

export interface MapOverlayLayoutProps {
  userId?: string
  chromeHidden?: boolean
  mobilePlannerOpen: boolean
  onToggleMobilePlanner: () => void
  onCloseMobilePlanner: () => void
  routeStopCount?: number
  hasRouteStops: boolean
  topBar: ReactNode
  navControls: ReactNode
  plannerPanel: ReactNode
}

export default function MapOverlayLayout({
  userId,
  chromeHidden = false,
  mobilePlannerOpen,
  onToggleMobilePlanner,
  routeStopCount = 0,
  hasRouteStops,
  topBar,
  navControls,
  plannerPanel,
}: MapOverlayLayoutProps) {
  const mobile = useMediaQuery('(max-width: 700px)')

  return (
    <Box sx={{
      position: 'absolute',
      left: 0,
      right: 0,
      top: chromeHidden ? 0 : { xs: 52, md: 56 },
      bottom: chromeHidden ? 0 : { xs: 'calc(56px + env(safe-area-inset-bottom))', md: 0 },
      transition: 'top 220ms cubic-bezier(0.4, 0, 0.2, 1), bottom 220ms cubic-bezier(0.4, 0, 0.2, 1)',
      zIndex: 1,
      pointerEvents: 'none',
    }}>
      {/* 顶部居中精简控制栏 */}
      <Box sx={{
        position: 'absolute',
        top: 12,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 2,
        display: 'flex',
        justifyContent: 'center',
      }}>
        {topBar}
      </Box>

      {/* 右下角垂直导航胶囊 */}
      <Box sx={{
        position: 'absolute',
        right: mobile ? 12 : 16,
        bottom: mobile ? (mobilePlannerOpen ? 'calc(38dvh + 12px)' : 36) : 40,
        zIndex: 2,
        transition: 'bottom 180ms ease',
      }}>
        {navControls}
      </Box>

      {/* 路线规划面板：移动端左下角拇指按钮 + 无遮罩底部分屏面板，桌面端左侧悬浮栏 */}
      {userId && (mobile ? <>
        {!mobilePlannerOpen && (
          <Box sx={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', bottom: 36, zIndex: 2 }}>
            <Button
              size="small"
              startIcon={<RouteIcon />}
              aria-expanded={false}
              onClick={onToggleMobilePlanner}
              sx={theme => ({
                ...mapPillSx(theme),
                height: 36,
                px: 1.5,
                borderRadius: 999,
                pointerEvents: 'auto',
                textTransform: 'none',
                fontSize: '0.8125rem',
                fontWeight: 500,
                color: 'text.primary',
                '& .MuiButton-startIcon': { mr: 0.5 },
              })}
            >
              {routeStopCount > 0 ? `路线 · ${routeStopCount}` : '路线'}
            </Button>
          </Box>
        )}

        {mobilePlannerOpen && (
          <Box
            role="region"
            aria-label="路线面板"
            sx={theme => ({
              ...mapSurfaceSx(theme),
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: '38dvh',
              zIndex: 3,
              pointerEvents: 'auto',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              borderRadius: '16px 16px 0 0',
              borderBottom: 0,
              borderLeft: 0,
              borderRight: 0,
            })}
          >
            {plannerPanel}
          </Box>
        )}
      </> : (
        <Box sx={{
          position: 'absolute',
          left: 16,
          top: 16,
          bottom: 36,
          zIndex: 1,
          width: hasRouteStops ? 'min(488px, calc(100% - 120px))' : 240,
        }}>
          {plannerPanel}
        </Box>
      ))}
    </Box>
  )
}
