import { useState } from 'react'
import MapAccordion from '../ui/MapAccordion'
import MapSwitch from '../ui/MapSwitch'

export interface StatisticsOptions {
  halls: boolean
  genres: boolean
  colours: boolean
  allFavorites: boolean
}

export default function StatisticsControls({ options, onChange }: {
  options: StatisticsOptions
  onChange: (options: StatisticsOptions) => void
}) {
  const [open, setOpen] = useState(false)
  return <MapAccordion id="map-route-statistics-label" controlsId="map-route-statistics" label="统计"
    expanded={open} onChange={setOpen} detailsSx={{ p: 0.5, display: 'grid', gap: 0.5 }}>
    <MapSwitch label="场馆" checked={options.halls} onChange={halls => onChange({ ...options, halls })} />
    <MapSwitch label="genre" checked={options.genres} onChange={genres => onChange({ ...options, genres })} />
    <MapSwitch label="颜色" checked={options.colours} onChange={colours => onChange({ ...options, colours })} />
    <MapSwitch label="全部收藏" checked={options.allFavorites}
      onChange={allFavorites => onChange({ ...options, allFavorites })} />
  </MapAccordion>
}
