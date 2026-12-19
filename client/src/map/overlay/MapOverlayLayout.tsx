import type { ReactNode } from 'react'
import { Box, Button, SvgIcon } from '@mui/material'
import { PanelExpandButton } from '../ui/PanelCollapseButton'
import { mapPillSx } from '../ui/tokens'

function MobileChevronIcon({ open }: { open: boolean }) {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      {open
        ? <path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
        : <path d="M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z" />}
    </SvgIcon>
  )
}

export interface MapOverlayLayoutProps {
  userId?: string
  settingsOpen: boolean
  onToggleSettings: () => void
  mobilePanelsOpen: boolean
  onToggleMobilePanels: () => void
  mobilePanel: 'settings' | 'planner'
  onMobilePanelChange: (panel: 'settings' | 'planner') => void
  hasRouteStops: boolean
  settingsPanel: ReactNode
  plannerPanel: ReactNode
}

export default function MapOverlayLayout({
  userId,
  settingsOpen,
  onToggleSettings,
  mobilePanelsOpen,
  onToggleMobilePanels,
  mobilePanel,
  onMobilePanelChange,
  hasRouteStops,
  settingsPanel,
  plannerPanel,
}: MapOverlayLayoutProps) {
  return (
    <Box sx={{
      position: 'absolute',
      left: 16,
      right: 16,
      top: 16,
      bottom: 36,
      zIndex: 1,
      pointerEvents: 'none',
      '@media (max-width: 700px)': { right: 8, left: 8, top: 12 },
    }}>
      <Box component="nav" aria-label="地图面板" sx={theme => ({
        display: 'none',
        position: 'absolute',
        right: 0,
        top: 0,
        pointerEvents: 'auto',
        alignItems: 'center',
        p: 0.25,
        gap: 0.25,
        ...mapPillSx(theme),
        '& button[aria-pressed="true"]': {
          bgcolor: 'action.selected',
          color: 'primary.main',
          fontWeight: 700,
        },
        '@media (max-width: 700px)': { display: 'flex' },
      })}>
        <Button
          size="small"
          aria-label={mobilePanelsOpen ? '收起面板' : '展开面板'}
          aria-expanded={mobilePanelsOpen}
          onClick={onToggleMobilePanels}
          sx={{ minWidth: 32, px: 0.5, borderRadius: 2 }}
        >
          <MobileChevronIcon open={mobilePanelsOpen} />
        </Button>
        {mobilePanelsOpen && <>
          <Button
            size="small"
            aria-pressed={mobilePanel === 'settings' || !userId}
            onClick={() => onMobilePanelChange('settings')}
            sx={{ minWidth: 48, px: 1.25, borderRadius: 2, textTransform: 'none' }}
          >
            设置
          </Button>
          {userId && (
            <Button
              size="small"
              aria-pressed={mobilePanel === 'planner'}
              onClick={() => onMobilePanelChange('planner')}
              sx={{ minWidth: 48, px: 1.25, borderRadius: 2, textTransform: 'none' }}
            >
              路线
            </Button>
          )}
        </>}
      </Box>

      <Box sx={{
        position: 'absolute',
        right: 0,
        top: 0,
        bottom: 0,
        width: settingsOpen ? 216 : 'auto',
        '@media (max-width: 700px)': {
          top: 44,
          width: 'min(248px, calc(100vw - 24px))',
          display: mobilePanelsOpen && (mobilePanel === 'settings' || !userId) ? 'block' : 'none',
        },
      }}>
        {!settingsOpen && (
          <PanelExpandButton
            side="right"
            label="设置"
            controlsId="map-settings-panel"
            onClick={onToggleSettings}
          />
        )}
        <Box
          id="map-settings-panel"
          sx={{
            height: '100%',
            display: settingsOpen ? 'block' : 'none',
            '@media (max-width: 700px)': { display: 'block' },
          }}
        >
          {settingsPanel}
        </Box>
      </Box>

      {userId && (
        <Box sx={{
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: hasRouteStops ? 'min(488px, calc(100% - 248px))' : 240,
          '@media (max-width: 700px)': {
            left: 'auto',
            right: 0,
            top: 44,
            width: 'min(248px, calc(100vw - 24px))',
            display: mobilePanelsOpen && mobilePanel === 'planner' ? 'block' : 'none',
          },
        }}>
          {plannerPanel}
        </Box>
      )}
    </Box>
  )
}
