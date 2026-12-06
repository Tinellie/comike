import { useCallback, useEffect, useState } from 'react'
import { Alert, Box, Button, FormControlLabel, MenuItem, Paper, Stack, Switch, TextField, Typography } from '@mui/material'
import { PieChart } from '@mui/x-charts/PieChart'
import Activity from './Activity'
import { adminRequest, adminUpdate } from '../social/twitterAccounts'
import type { TwitterAccountStatus } from '../social/twitterAccounts'
import { useAuth } from '../auth/context'

interface User { id: string; username: string; permissionLevel: number }

function Account({ account, now, refresh }: { account: TwitterAccountStatus; now: number; refresh: () => Promise<void> }) {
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
  async function adjustUsage(delta: 10 | -10) {
    setSaving(true)
    try {
      await adminUpdate(`/twitter-accounts/${account.id}/usage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ delta }),
      })
      setError(null)
      await refresh()
    } catch (reason) {
      console.error('Twitter account usage adjustment failed:', reason)
      setError(reason instanceof Error ? reason.message : '计数调整失败')
    } finally { setSaving(false) }
  }
  const seconds = account.nextRefill ? Math.max(0, Math.ceil((Date.parse(account.nextRefill) - now) / 1000)) : 0
  const used = Math.min(account.usage, 30)
  return <Paper variant="outlined" sx={{ p: 2, minWidth: 220, flex: 1 }}>
    <Stack spacing={1} sx={{ alignItems: 'center' }}>
      <Typography>Twitter {account.id}</Typography>
      <Box sx={{ position: 'relative', width: 120, height: 120 }}>
        <PieChart width={120} height={120} hideLegend series={[{ innerRadius: 38, outerRadius: 53,
          data: [{ id: 'used', value: used, color: account.locked ? '#d32f2f' : '#1976d2' },
            { id: 'free', value: Math.max(0, 30 - used), color: '#e0e0e0' }] }]} />
        <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          {account.usage}/30
        </Box>
      </Box>
      <Typography variant="body2">{!account.enabled ? '已停用' : account.locked ? '冷却中' : account.configured ? '可用' : '未配置'}
        {account.nextRefill && ` · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`}</Typography>
      <Stack direction="row" spacing={1}>
        <Button size="small" variant="outlined" disabled={saving || account.usage === 0}
          onClick={() => { void adjustUsage(-10) }}>-10</Button>
        <Button size="small" variant="outlined" disabled={saving}
          onClick={() => { void adjustUsage(10) }}>+10</Button>
      </Stack>
      <FormControlLabel label="启用" control={<Switch checked={account.enabled} disabled={saving}
        onChange={(_, checked) => { void save(checked, false) }} />} />
      <TextField fullWidth size="small" type="password" label="API Key" value={key}
        onChange={event => setKey(event.target.value)} autoComplete="new-password" />
      <Button disabled={saving || !key} onClick={() => { void save(account.enabled, true) }}>保存</Button>
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  </Paper>
}

export default function Dashboard() {
  const { user } = useAuth()
  const [accounts, setAccounts] = useState<TwitterAccountStatus[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [error, setError] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now)
  const refresh = useCallback(async () => {
    const result = await adminRequest<TwitterAccountStatus[]>('/twitter-accounts')
    setNow(Date.now())
    setAccounts(result)
  }, [])
  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [accountList, userList] = await Promise.all([
          adminRequest<TwitterAccountStatus[]>('/twitter-accounts'), adminRequest<User[]>('/users'),
        ])
        if (active) { setAccounts(accountList); setUsers(userList); setError(null) }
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
  }, [])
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
    <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
      {accounts.map(account => <Account key={account.id} account={account} now={now} refresh={refresh} />)}
    </Stack>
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
