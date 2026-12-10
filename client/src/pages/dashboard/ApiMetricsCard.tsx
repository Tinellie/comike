import { Box, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { LineChart } from '@mui/x-charts/LineChart'
import type { TwitterApiIoMetrics, TwitterApiIoMetricsRange } from '../../social/twitterAccounts'

export default function ApiMetricsCard({ provider, range, metrics, onRangeChange }: {
  provider: 'tweetapi' | 'twitterapi-io' | undefined
  range: TwitterApiIoMetricsRange
  metrics: TwitterApiIoMetrics | null
  onRangeChange: (range: TwitterApiIoMetricsRange) => void
}) {
  const isLegacy = provider === 'twitterapi-io'
  const unitLabel = isLegacy ? '消耗 Credit' : '消耗 Units'

  return <Paper variant="outlined" sx={{ p: 2 }}>
    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1 }}>
      <Box>
        <Typography variant="h6">{isLegacy ? 'TwitterAPI.io 调用统计' : 'TweetAPI 调用统计'}</Typography>
        <Typography variant="caption" color="text.secondary">
          {metrics
            ? `${range === '24h' ? '近 24 小时' : '近 1 小时'}：调用 ${metrics.totalCalls} 次 · 消耗 ${metrics.totalCredits.toLocaleString()} ${isLegacy ? 'credits' : 'units'}`
            : '加载中…'}
        </Typography>
      </Box>
      <ToggleButtonGroup
        size="small"
        exclusive
        value={range}
        onChange={(_, value: TwitterApiIoMetricsRange | null) => { if (value) onRangeChange(value) }}
      >
        <ToggleButton value="24h">24 小时</ToggleButton>
        <ToggleButton value="1h">1 小时</ToggleButton>
      </ToggleButtonGroup>
    </Stack>

    {metrics && <LineChart
      height={280}
      xAxis={[{ scaleType: 'point', data: metrics.buckets.map(bucket => bucket.label) }]}
      yAxis={[
        { id: 'calls', position: 'left', label: '调用次数', min: 0 },
        { id: 'credits', position: 'right', label: unitLabel, min: 0 },
      ]}
      series={[
        { id: 'calls', yAxisId: 'calls', label: '调用次数', data: metrics.buckets.map(bucket => bucket.calls), color: '#1976d2', showMark: false },
        { id: 'credits', yAxisId: 'credits', label: unitLabel, data: metrics.buckets.map(bucket => bucket.credits), color: '#ed6c02', showMark: false },
      ]}
      grid={{ horizontal: true }}
    />}

    {metrics && metrics.recent.length > 0 && <Stack spacing={0.5} sx={{ mt: 1.5, pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
      <Typography variant="caption" color="text.secondary">最近操作记录</Typography>
      {metrics.recent.slice(0, 6).map(item => <Stack key={item.id} direction="row" spacing={1.5}
        sx={{ fontSize: '0.8rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
        <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
          {new Date(item.createdAt).toLocaleString('zh-CN', { hour12: false })}
        </Typography>
        <Typography variant="body2" sx={{ flex: 1, minWidth: 160 }}>{item.summary}</Typography>
        <Typography variant="caption" color={item.status === 'failed' ? 'error.main' : 'success.main'}>
          {item.status === 'failed' ? '失败' : `${item.resultCount} 条`}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          -{item.creditsUsed} {isLegacy ? 'credit' : 'unit'}
        </Typography>
      </Stack>)}
    </Stack>}
  </Paper>
}
