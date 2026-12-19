import { useState } from 'react'
import { Alert, Box, Button, Divider, IconButton, LinearProgress, Popover, Slider, Stack, SvgIcon, Tooltip, Typography } from '@mui/material'
import MapSwitch from '../ui/MapSwitch'
import { mapAlertSx, mapPillSx, mapSurfaceSx, mapTooltipProps } from '../ui/tokens'

function MyLocationIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0 0 13 3.06V1h-2v2.06A8.994 8.994 0 0 0 3.06 11H1v2h2.06A8.994 8.994 0 0 0 11 20.94V23h2v-2.06A8.994 8.994 0 0 0 20.94 13H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z" />
    </SvgIcon>
  )
}

function CompassIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm0 18a8 8 0 1 1 8-8 8 8 0 0 1-8 8zm-3.5-3.5 5.2-2.2 2.2-5.2-5.2 2.2zm3.5-3.4a1.1 1.1 0 1 1 1.1-1.1 1.1 1.1 0 0 1-1.1 1.1z" />
    </SvgIcon>
  )
}

function RotateIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M7.11 8.53 5.7 7.11C4.8 8.27 4.24 9.61 4.07 11h2.02c.14-.87.49-1.72 1.02-2.47zM6.09 13H4.07c.17 1.39.72 2.73 1.62 3.89l1.41-1.42c-.52-.75-.87-1.59-1.01-2.47zm1.01 5.32c1.16.9 2.51 1.44 3.9 1.61V17.9c-.87-.15-1.71-.49-2.46-1.03L7.1 18.32zM13 4.07V1L8.45 5.55 13 10V6.09c2.84.48 5 2.94 5 5.91s-2.16 5.43-5 5.91v2.02c3.95-.49 7-3.85 7-7.93s-3.05-7.44-7-7.93z" />
    </SvgIcon>
  )
}

function ResetRotationIcon() {
  return (
    <SvgIcon sx={{ fontSize: 15 }} viewBox="0 0 24 24">
      <path d="M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4z" />
    </SvgIcon>
  )
}

function AddIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" />
    </SvgIcon>
  )
}

function RemoveIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M19 13H5v-2h14z" />
    </SvgIcon>
  )
}

function FitViewIcon() {
  return (
    <SvgIcon sx={{ fontSize: 18 }} viewBox="0 0 24 24">
      <path d="M17 4h3a2 2 0 0 1 2 2v2h-2V6h-3zM4 8V6h3V4H4a2 2 0 0 0-2 2v2zm16 8v2h-3v2h3a2 2 0 0 0 2-2v-2zM7 18H4v-2H2v2a2 2 0 0 0 2 2h3zM18 8H6v8h12z" />
    </SvgIcon>
  )
}

const LEFT_TOOLTIP = mapTooltipProps('left')

export interface BasemapSatelliteControlProps {
  satelliteVisible: boolean
  satelliteError: boolean
  onSatelliteChange: (checked: boolean) => void
  onRetrySatellite: () => void
}

export function BasemapSatelliteControl({
  satelliteVisible,
  satelliteError,
  onSatelliteChange,
  onRetrySatellite,
}: BasemapSatelliteControlProps) {
  return <>
    <MapSwitch label="卫星底图" checked={satelliteVisible} onChange={onSatelliteChange} />
    {satelliteVisible && satelliteError && (
      <Alert severity="warning" sx={mapAlertSx} action={
        <Button size="small" onClick={onRetrySatellite}>重试</Button>
      }>
        瓦片加载失败
      </Alert>
    )}
  </>
}

export interface MapNavControlsProps {
  locationEnabled: boolean
  locationLoading: boolean
  locationWarning: string | null
  canRetryLocation: boolean
  onLocationChange: (checked: boolean) => void
  onRetryLocation: () => void
  rotation: number
  directionActive: boolean
  directionError: string | null
  onDirectionChange: (checked: boolean) => void
  onRotationChange: (value: number) => void
  onRotationCommit: (value: number) => void
  onResetRotation: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onFit: () => void
}

export default function MapNavControls({
  locationEnabled,
  locationLoading,
  locationWarning,
  canRetryLocation,
  onLocationChange,
  onRetryLocation,
  rotation,
  directionActive,
  directionError,
  onDirectionChange,
  onRotationChange,
  onRotationCommit,
  onResetRotation,
  onZoomIn,
  onZoomOut,
  onFit,
}: MapNavControlsProps) {
  const [rotationAnchor, setRotationAnchor] = useState<HTMLElement | null>(null)
  const rotationOpen = Boolean(rotationAnchor)
  const hasNotice = (locationEnabled && (locationLoading || Boolean(locationWarning))) || Boolean(directionError)

  return (
    <Box sx={{ position: 'relative', pointerEvents: 'none' }}>
      {hasNotice && (
        <Stack
          spacing={0.75}
          sx={{
            position: 'absolute',
            right: 'calc(100% + 8px)',
            bottom: 0,
            width: 220,
            pointerEvents: 'auto',
          }}
        >
          {locationEnabled && locationLoading && (
            <Box sx={theme => ({ ...mapPillSx(theme), p: 1, borderRadius: 2 })}>
              <LinearProgress aria-label="正在定位" />
            </Box>
          )}
          {locationEnabled && locationWarning && (
            <Alert severity="warning" sx={[mapAlertSx, { boxShadow: 2 }]} action={canRetryLocation ? (
              <Button size="small" onClick={onRetryLocation}>重试</Button>
            ) : undefined}>
              {locationWarning}
            </Alert>
          )}
          {directionError && (
            <Alert severity="warning" sx={[mapAlertSx, { boxShadow: 2 }]}>
              {directionError}
            </Alert>
          )}
        </Stack>
      )}

      <Stack
        sx={theme => ({
          ...mapPillSx(theme),
          borderRadius: 999,
          p: 0.375,
          gap: 0.25,
          alignItems: 'center',
          pointerEvents: 'auto',
        })}
      >
        <Tooltip title="我的位置" {...LEFT_TOOLTIP}>
          <IconButton
            size="small"
            color={locationEnabled ? 'primary' : 'default'}
            aria-label="我的位置"
            aria-pressed={locationEnabled}
            onClick={() => onLocationChange(!locationEnabled)}
            sx={{
              bgcolor: locationEnabled ? 'action.selected' : 'transparent',
              '&:hover': { bgcolor: locationEnabled ? 'action.selected' : 'action.hover' },
            }}
          >
            <MyLocationIcon />
          </IconButton>
        </Tooltip>

        <Tooltip title={directionActive ? '停止跟随方向' : '跟随方向'} {...LEFT_TOOLTIP}>
          <IconButton
            size="small"
            color={directionActive ? 'primary' : 'default'}
            aria-label="跟随设备方向"
            aria-pressed={directionActive}
            onClick={() => onDirectionChange(!directionActive)}
            sx={{
              bgcolor: directionActive ? 'action.selected' : 'transparent',
              '&:hover': { bgcolor: directionActive ? 'action.selected' : 'action.hover' },
            }}
          >
            <CompassIcon />
          </IconButton>
        </Tooltip>

        <Tooltip title="旋转角度" {...LEFT_TOOLTIP}>
          <IconButton
            size="small"
            color={rotationOpen ? 'primary' : 'default'}
            aria-label="旋转角度"
            aria-expanded={rotationOpen}
            onClick={event => setRotationAnchor(rotationOpen ? null : event.currentTarget)}
            sx={{
              bgcolor: rotationOpen ? 'action.selected' : 'transparent',
              '&:hover': { bgcolor: rotationOpen ? 'action.selected' : 'action.hover' },
            }}
          >
            <RotateIcon />
          </IconButton>
        </Tooltip>

        <Divider flexItem sx={{ mx: 0.5, my: 0.25 }} />

        <Tooltip title="放大" {...LEFT_TOOLTIP}>
          <IconButton
            size="small"
            aria-label="放大"
            onClick={onZoomIn}
            sx={{ '@media (max-width: 700px)': { display: 'none' } }}
          >
            <AddIcon />
          </IconButton>
        </Tooltip>

        <Tooltip title="缩小" {...LEFT_TOOLTIP}>
          <IconButton
            size="small"
            aria-label="缩小"
            onClick={onZoomOut}
            sx={{ '@media (max-width: 700px)': { display: 'none' } }}
          >
            <RemoveIcon />
          </IconButton>
        </Tooltip>

        <Tooltip title="复位视角" {...LEFT_TOOLTIP}>
          <IconButton size="small" aria-label="复位视角" onClick={onFit}>
            <FitViewIcon />
          </IconButton>
        </Tooltip>
      </Stack>

      <Popover
        open={rotationOpen}
        anchorEl={rotationAnchor}
        onClose={() => setRotationAnchor(null)}
        anchorOrigin={{ vertical: 'center', horizontal: 'left' }}
        transformOrigin={{ vertical: 'center', horizontal: 'right' }}
        slotProps={{
          paper: {
            elevation: 0,
            sx: theme => ({
              ...mapSurfaceSx(theme),
              mr: 1,
              width: 184,
              px: 1.5,
              py: 1,
            }),
          },
        }}
      >
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography variant="body2" sx={{ fontSize: '0.8125rem', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>
            旋转 {Math.round(rotation)}°
          </Typography>
          <Tooltip title="重置旋转" {...mapTooltipProps('top')}>
            <IconButton size="small" aria-label="重置旋转" onClick={onResetRotation} sx={{ p: 0.25 }}>
              <ResetRotationIcon />
            </IconButton>
          </Tooltip>
        </Stack>
        <Slider
          size="small"
          aria-label="旋转角度"
          value={rotation}
          min={-180}
          max={180}
          step={1}
          disabled={directionActive}
          valueLabelDisplay="auto"
          valueLabelFormat={value => `${Math.round(value)}°`}
          onChange={(_, value) => {
            if (typeof value === 'number') onRotationChange(value)
          }}
          onChangeCommitted={(_, value) => {
            if (typeof value === 'number') onRotationCommit(value)
          }}
          sx={{ py: 0.75 }}
        />
      </Popover>
    </Box>
  )
}
