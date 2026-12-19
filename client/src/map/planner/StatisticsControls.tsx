import { Box } from '@mui/material'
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
  return (
    <Box role="group" aria-label="统计维度" sx={{ display: 'grid', gap: 0.25 }}>
      <MapSwitch label="场馆" checked={options.halls} onChange={halls => { onChange({ ...options, halls }); recordActivity('地图设置', `统计场馆 ${halls ? '开启' : '关闭'}`) }} />
      <MapSwitch label="类别" checked={options.genres} onChange={genres => { onChange({ ...options, genres }); recordActivity('地图设置', `统计 genre ${genres ? '开启' : '关闭'}`) }} />
      <MapSwitch label="颜色" checked={options.colours} onChange={colours => { onChange({ ...options, colours }); recordActivity('地图设置', `统计颜色 ${colours ? '开启' : '关闭'}`) }} />
      <MapSwitch label="全部收藏" checked={options.allFavorites}
        onChange={allFavorites => { onChange({ ...options, allFavorites }); recordActivity('地图设置', `统计全部收藏 ${allFavorites ? '开启' : '关闭'}`) }} />
    </Box>
  )
}
