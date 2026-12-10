import { Alert, Button, Stack, Typography } from '@mui/material'
import type { MapVacancy } from '../api'
import LocationText from '../../locations/LocationText'

export default function VacancyDetailView({ vacancy, onClose }: { vacancy: MapVacancy; onClose: () => void }) {
  return <Stack spacing={2} sx={{ p: 3 }}>
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
      <Typography variant="h5">未匹配社团的位置</Typography>
      <Button onClick={onClose}>关闭</Button>
    </Stack>
    <Typography><LocationText location={vacancy} /> · C{vacancy.comiket} · {vacancy.weekday}曜日</Typography>
    <Alert severity="info">地图中存在此半摊位，但当前数据库中没有对应社团；这不代表官方确认的空摊位。</Alert>
    <Typography color="text.secondary">
      场馆：{vacancy.hall_group}<br />
      最后比对：{vacancy.checked_at}
    </Typography>
  </Stack>
}
