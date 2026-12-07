import { useState } from 'react'
import MapAccordion from '../ui/MapAccordion'
import MapSwitch from '../ui/MapSwitch'
import { recordActivity } from '../../activity'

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
    <MapSwitch label="场馆" checked={options.halls} onChange={halls => { onChange({ ...options, halls }); recordActivity('地图设置', `统计场馆 ${halls ? '开启' : '关闭'}`) }} />
    <MapSwitch label="genre" checked={options.genres} onChange={genres => { onChange({ ...options, genres }); recordActivity('地图设置', `统计 genre ${genres ? '开启' : '关闭'}`) }} />
    <MapSwitch label="颜色" checked={options.colours} onChange={colours => { onChange({ ...options, colours }); recordActivity('地图设置', `统计颜色 ${colours ? '开启' : '关闭'}`) }} />
    <MapSwitch label="全部收藏" checked={options.allFavorites}
      onChange={allFavorites => { onChange({ ...options, allFavorites }); recordActivity('地图设置', `统计全部收藏 ${allFavorites ? '开启' : '关闭'}`) }} />
  </MapAccordion>
}
