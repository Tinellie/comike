import { Alert, Button, LinearProgress } from '@mui/material'
import type { MapHall } from '../hall/halls'
import MapSwitch from '../ui/MapSwitch'

interface Props {
  halls: MapHall[]
  pdfVisible: boolean
  onPdfChange: (visible: boolean) => void
  pdfImages: ReadonlyMap<MapHall, HTMLImageElement>
  pdfError: string | null
  retryPdf: () => void
  routesVisible: boolean
  onRoutesChange: (visible: boolean) => void
}

export default function MapLayersSettings({ halls, pdfVisible, onPdfChange, pdfImages, pdfError, retryPdf,
  routesVisible, onRoutesChange }: Props) {
  return <>
    <MapSwitch label="PDF 原图" checked={pdfVisible} onChange={onPdfChange} />
    {pdfVisible && !pdfError && halls.some(hall => !pdfImages.has(hall))
      && <LinearProgress aria-label="加载 PDF 原图" />}
    {pdfVisible && pdfError && <Alert severity="warning" action={<Button onClick={retryPdf}>重试</Button>}>{pdfError}</Alert>}
    <MapSwitch label="路径图" checked={routesVisible} disabled={!halls.some(hall => hall.pathGraph?.edges.length)}
      onChange={onRoutesChange} />
  </>
}
