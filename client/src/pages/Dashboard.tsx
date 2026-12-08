import { useCallback, useEffect, useState } from 'react'
import {
  Alert, Box, Button, Divider, FormControlLabel, MenuItem, Paper, Stack, Switch, TextField,
  ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'
import { PieChart } from '@mui/x-charts/PieChart'
import { LineChart } from '@mui/x-charts/LineChart'
import Activity from './Activity'
import { adminRequest, adminUpdate } from '../social/twitterAccounts'
import type {
  TwitterAccountStatus, TwitterApiIoCreditStatus, TwitterApiIoMetrics, TwitterApiIoMetricsRange,
} from '../social/twitterAccounts'
import { useAuth } from '../auth/context'

interface User { id: string; username: string; permissionLevel: number }

function CompactAccount({ account, now, refresh }: { account: TwitterAccountStatus; now: number; refresh: () => Promise<void> }) {
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function save(enabled: boolean, updateKey: boolean) {
    setSaving(true)
    try {
      await adminUpdate(`/twitter-accounts/${account.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, ...(updateKey ? { key } : {}) }),
      })
      if (updateKey) setKey('')
      setError(null)
      await refresh()
    } catch (reason) {
      console.error('Twitter account update failed:', reason)
      setError(reason instanceof Error ? reason.message : '账户设置失败')
    } finally { setSaving(false) }
  }
  const seconds = account.nextRefill ? Math.max(0, Math.ceil((Date.parse(account.nextRefill) - now) / 1000)) : 0
  const used = Math.min(account.usage, 30)
  return <Stack spacing={0.75} sx={{ alignItems: 'center', flex: 1, minWidth: 150 }}>
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
      <Typography variant="subtitle2">Twitter {account.id}</Typography>
      <FormControlLabel sx={{ mr: 0 }} label={<Typography variant="caption">启用</Typography>}
        control={<Switch size="small" checked={account.enabled} disabled={saving}
          onChange={(_, checked) => { void save(checked, false) }} />} />
    </Stack>
    <Box sx={{ position: 'relative', width: 76, height: 76 }}>
      <PieChart width={76} height={76} hideLegend series={[{
        innerRadius: 24, outerRadius: 34,
        data: [
          { id: 'used', value: used, color: account.locked ? '#d32f2f' : '#1976d2' },
          { id: 'free', value: Math.max(0, 30 - used), color: '#e0e0e0' },
        ],
      }]} />
      <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none', fontSize: '0.75rem' }}>
        {account.usage}/30
      </Box>
    </Box>
    <Typography variant="caption" color="text.secondary">
      {!account.enabled ? '已停用' : account.locked ? '冷却中' : account.configured ? '可用' : '未配置'}
      {account.nextRefill && ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}
    </Typography>
    <Stack direction="row" spacing={0.5} sx={{ width: '100%' }}>
      <TextField fullWidth size="small" type="password" label="API Key" value={key}
        onChange={event => setKey(event.target.value)} autoComplete="new-password" />
      <Button size="small" disabled={saving || !key} onClick={() => { void save(account.enabled, true) }}>保存</Button>
    </Stack>
    {error && <Alert severity="error" sx={{ width: '100%', py: 0 }}>{error}</Alert>}
  </Stack>
}

function CreditCard({ status }: { status: TwitterApiIoCreditStatus | null }) {
  const isTweetApi = status?.provider !== 'twitterapi-io'
  const remaining = status?.credits ?? 0
  const max = status?.maxCredits ?? 0
  const hasRatio = !!status?.configured && max > 0 && status.credits !== null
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

export default function Dashboard() {
  const { user } = useAuth()
  const [accounts, setAccounts] = useState<TwitterAccountStatus[]>([])
  const [creditStatus, setCreditStatus] = useState<TwitterApiIoCreditStatus | null>(null)
  const [range, setRange] = useState<TwitterApiIoMetricsRange>('24h')
  const [metrics, setMetrics] = useState<TwitterApiIoMetrics | null>(null)
  const [users, setUsers] = useState<User[]>([])
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now)

  const refresh = useCallback(async () => {
    const [accountList, credits] = await Promise.all([
      adminRequest<TwitterAccountStatus[]>('/twitter-accounts'),
      adminRequest<TwitterApiIoCreditStatus>('/twitterapi-io/status'),
    ])
    setNow(Date.now())
    setAccounts(accountList)
    setCreditStatus(credits)
  }, [])

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [accountList, userList, credits, metricData] = await Promise.all([
          adminRequest<TwitterAccountStatus[]>('/twitter-accounts'),
          adminRequest<User[]>('/users'),
          adminRequest<TwitterApiIoCreditStatus>('/twitterapi-io/status'),
          adminRequest<TwitterApiIoMetrics>(`/twitterapi-io/metrics?range=${range}`),
        ])
        if (active) {
          setAccounts(accountList)
          setUsers(userList)
          setCreditStatus(credits)
          setMetrics(metricData)
          setError(null)
        }
      } catch (reason) {
        if (active) {
          console.error('Dashboard loading failed:', reason)
          setError(reason instanceof Error ? reason.message : '面板读取失败')
        }
      }
    }
    void load()
    const timer = setInterval(() => { setNow(Date.now()); void load() }, 3000)
    return () => { active = false; clearInterval(timer) }
  }, [range])

  async function setLevel(id: string, permissionLevel: number) {
    try {
      await adminUpdate(`/users/${id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ permissionLevel }),
      })
      setUsers(previous => previous.map(item => item.id === id ? { ...item, permissionLevel } : item))
      setError(null)
    } catch (reason) {
      console.error('User permission update failed:', reason)
      setError(reason instanceof Error ? reason.message : '权限设置失败')
    }
  }

  return <Stack spacing={2} sx={{ p: 2 }}>
    <Typography variant="h5">Dashboard</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    <Stack direction={{ xs: 'column', lg: 'row' }} spacing={2} sx={{ alignItems: 'stretch' }}>
      <Paper variant="outlined" sx={{ p: 2, flex: 1 }}>
        <Typography variant="subtitle1" sx={{ mb: 1.5 }}>Twitter 账户池</Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}
          divider={<Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', sm: 'block' } }} />}>
          {accounts.map(account => <CompactAccount key={account.id} account={account} now={now} refresh={refresh} />)}
        </Stack>
      </Paper>
      <CreditCard status={creditStatus} />
    </Stack>
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1 }}>
        <Box>
          <Typography variant="h6">
            {creditStatus?.provider === 'twitterapi-io' ? 'TwitterAPI.io 调用统计' : 'TweetAPI 调用统计'}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {metrics
              ? `${range === '24h' ? '近 24 小时' : '近 1 小时'}：调用 ${metrics.totalCalls} 次 · 消耗 ${metrics.totalCredits.toLocaleString()} ${creditStatus?.provider === 'twitterapi-io' ? 'credits' : 'units'}`
              : '加载中…'}
          </Typography>
        </Box>
        <ToggleButtonGroup size="small" exclusive value={range}
          onChange={(_, value: TwitterApiIoMetricsRange | null) => { if (value) setRange(value) }}>
          <ToggleButton value="24h">24 小时</ToggleButton>
          <ToggleButton value="1h">1 小时</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      {metrics && <LineChart
        height={280}
        xAxis={[{ scaleType: 'point', data: metrics.buckets.map(bucket => bucket.label) }]}
        yAxis={[
          { id: 'calls', position: 'left', label: '调用次数', min: 0 },
          { id: 'credits', position: 'right', label: creditStatus?.provider === 'twitterapi-io' ? '消耗 Credit' : '消耗 Units', min: 0 },
        ]}
        series={[
          { id: 'calls', yAxisId: 'calls', label: '调用次数', data: metrics.buckets.map(bucket => bucket.calls), color: '#1976d2', showMark: false },
          { id: 'credits', yAxisId: 'credits', label: creditStatus?.provider === 'twitterapi-io' ? '消耗 Credit' : '消耗 Units', data: metrics.buckets.map(bucket => bucket.credits), color: '#ed6c02', showMark: false },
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
            -{item.creditsUsed} {creditStatus?.provider === 'twitterapi-io' ? 'credit' : 'unit'}
          </Typography>
        </Stack>)}
      </Stack>}
    </Paper>
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="h6">用户权限</Typography>
      <Stack spacing={1} sx={{ mt: 1 }}>
        {users.map(item => <Stack key={item.id} direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Typography sx={{ minWidth: 140 }}>{item.username}</Typography>
          <TextField select size="small" value={item.permissionLevel} disabled={item.id === user?.id}
            onChange={event => { void setLevel(item.id, Number(event.target.value)) }}>
            <MenuItem value={0}>新用户</MenuItem>
            <MenuItem value={1}>认证用户</MenuItem>
            <MenuItem value={2}>管理员</MenuItem>
          </TextField>
        </Stack>)}
      </Stack>
    </Paper>
    <Paper variant="outlined"><Activity /></Paper>
  </Stack>
}
