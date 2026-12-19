import type { ReactNode } from 'react'
import { Box, Button, SvgIcon } from '@mui/material'
import { mapPillSx } from '../ui/tokens'

function RouteIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M19 15.18V7c0-2.21-1.79-4-4-4s-4 1.79-4 4v10c0 1.1-.9 2-2 2s-2-.9-2-2V8.82C8.16 8.4 9 7.3 9 6c0-1.66-1.34-3-3-3S3 4.34 3 6c0 1.3.84 2.4 2 2.82V17c0 2.21 1.79 4 4 4s4-1.79 4-4V7c0-1.1.9-2 2-2s2 .9 2 2v8.18c-1.16.41-2 1.51-2 2.82 0 1.66 1.34 3 3 3s3-1.34 3-3c0-1.3-.84-2.4-2-2.82z" />
    </SvgIcon>
  )
}

export interface MapOverlayLayoutProps {
  userId?: string
  mobilePlannerOpen: boolean
  onToggleMobilePlanner: () => void
  hasRouteStops: boolean
  topBar: ReactNode
  navControls: ReactNode
  plannerPanel: ReactNode
}

export default function MapOverlayLayout({
  userId,
  mobilePlannerOpen,
  onToggleMobilePlanner,
  hasRouteStops,
  topBar,
  navControls,
  plannerPanel,
}: MapOverlayLayoutProps) {
  return (
    <Box sx={{ position: 'absolute', inset: 0, zIndex: 1, pointerEvents: 'none' }}>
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
        right: 16,
        bottom: 40,
        zIndex: 2,
        '@media (max-width: 700px)': { right: 12, bottom: 36 },
      }}>
        {navControls}
      </Box>

      {/* 左侧路线规划面板 */}
      {userId && <>
        <Box sx={{
          display: 'none',
          position: 'absolute',
          left: 12,
          top: 60,
          zIndex: 2,
          '@media (max-width: 700px)': { display: 'block' },
        }}>
          <Button
            size="small"
            startIcon={<RouteIcon />}
            aria-expanded={mobilePlannerOpen}
            onClick={onToggleMobilePlanner}
            sx={theme => ({
              ...mapPillSx(theme),
              height: 32,
              px: 1.25,
              borderRadius: 999,
              pointerEvents: 'auto',
              textTransform: 'none',
              fontSize: '0.8125rem',
              fontWeight: mobilePlannerOpen ? 700 : 500,
              color: mobilePlannerOpen ? 'primary.main' : 'text.primary',
              bgcolor: mobilePlannerOpen ? 'action.selected' : undefined,
              '& .MuiButton-startIcon': { mr: 0.5 },
            })}
          >
            路线
          </Button>
        </Box>

        <Box sx={{
          position: 'absolute',
          left: 16,
          top: 16,
          bottom: 36,
          zIndex: 1,
          width: hasRouteStops ? 'min(488px, calc(100% - 120px))' : 240,
          '@media (max-width: 700px)': {
            left: 12,
            top: 100,
            bottom: 36,
            width: 'min(260px, calc(100vw - 24px))',
            display: mobilePlannerOpen ? 'block' : 'none',
          },
        }}>
          {plannerPanel}
        </Box>
      </>}
    </Box>
  )
}
