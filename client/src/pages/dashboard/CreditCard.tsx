import { Box, Paper, Stack, Typography } from '@mui/material'
import { PieChart } from '@mui/x-charts/PieChart'
import type { TwitterApiIoCreditStatus } from '../../social/twitterAccounts'

export default function CreditCard({ status }: { status: TwitterApiIoCreditStatus | null }) {
  const isTweetApi = status?.provider !== 'twitterapi-io'
  const remaining = status?.credits ?? 0
  const max = status?.maxCredits ?? 0
  const hasRatio = Boolean(status?.configured) && max > 0 && status?.credits !== null
  const clamped = hasRatio ? Math.min(remaining, max) : 0
  const consumed = hasRatio ? Math.max(0, max - clamped) : 1
  const ratio = hasRatio ? clamped / max : 0
  const percent = hasRatio ? Math.round(ratio * 100) : 0
  const color = ratio < 0.1 ? '#d32f2f' : ratio < 0.25 ? '#ed6c02' : '#2e7d32'

  return <Paper variant="outlined" sx={{ p: 2, minWidth: 220, width: { lg: 260 }, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
    <Stack spacing={1} sx={{ alignItems: 'center' }}>
      <Typography variant="subtitle1">{isTweetApi ? 'TweetAPI Units' : 'TwitterAPI.io Credit'}</Typography>
      <Box sx={{ position: 'relative', width: 120, height: 120 }}>
        <PieChart width={120} height={120} hideLegend series={[{
          innerRadius: 38, outerRadius: 53,
          data: [
            { id: 'remaining', value: hasRatio ? clamped : 0, color },
            { id: 'consumed', value: consumed, color: '#e0e0e0' },
          ],
        }]} />
        <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', fontWeight: 600 }}>
          {hasRatio ? `${percent}%` : '—'}
        </Box>
      </Box>
      <Typography variant="body2">
        {!status?.configured ? '未配置 API Key' : hasRatio ? `${remaining.toLocaleString()} / ${max.toLocaleString()}` : '等待同步余量'}
      </Typography>
      {isTweetApi && status?.usedUnits !== null && status?.usedUnits !== undefined && <Typography variant="caption" color="text.secondary">
        本周期已用 {status.usedUnits.toLocaleString()}
        {status.periodEnd ? ` · 重置 ${new Date(status.periodEnd).toLocaleDateString('zh-CN')}` : ''}
      </Typography>}
      {status?.updatedAt && <Typography variant="caption" color="text.secondary">
        更新于 {new Date(status.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}
      </Typography>}
    </Stack>
  </Paper>
}
