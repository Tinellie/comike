import { Alert, Button, LinearProgress } from '@mui/material'
import MapSwitch from '../ui/MapSwitch'
import { mapAlertSx } from '../ui/tokens'

export interface MapDisplaySettingsProps {
  boothImagesEnabled: boolean
  onBoothImagesChange: (visible: boolean) => void
  boothImagesLoading: boolean
  boothImagesError: string | null
  retryBoothImages: () => void
}

export default function MapDisplaySettings({
  boothImagesEnabled,
  onBoothImagesChange,
  boothImagesLoading,
  boothImagesError,
  retryBoothImages,
}: MapDisplaySettingsProps) {
  return <>
    <MapSwitch label="摊位图片" checked={boothImagesEnabled} onChange={onBoothImagesChange} />
    {boothImagesEnabled && boothImagesLoading && <LinearProgress aria-label="加载摊位图片信息" />}
    {boothImagesEnabled && boothImagesError && (
      <Alert severity="warning" sx={mapAlertSx} action={
        <Button size="small" onClick={retryBoothImages}>重试</Button>
      }>
        {boothImagesError}
      </Alert>
    )}
  </>
}
