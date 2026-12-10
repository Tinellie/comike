import { useState } from 'react'
import { Alert, Box, Button, Divider, FormControlLabel, Paper, Stack, Switch, TextField, Typography } from '@mui/material'
import { PieChart } from '@mui/x-charts/PieChart'
import { adminUpdate } from '../../social/twitterAccounts'
import type { TwitterAccountStatus } from '../../social/twitterAccounts'

function CompactAccount({ account, now, refresh }: { account: TwitterAccountStatus; now: number; refresh: () => Promise<void> }) {
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(enabled: boolean, updateKey: boolean) {
    setSaving(true)
    try {
      await adminUpdate(`/twitter-accounts/${account.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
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
      <FormControlLabel
        sx={{ mr: 0 }}
        label={<Typography variant="caption">启用</Typography>}
        control={<Switch size="small" checked={account.enabled} disabled={saving}
          onChange={(_, checked) => { void save(checked, false) }} />}
      />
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

export default function TwitterAccountPoolCard({ accounts, now, onRefresh }: {
  accounts: TwitterAccountStatus[]
  now: number
  onRefresh: () => Promise<void>
}) {
  return <Paper variant="outlined" sx={{ p: 2, flex: 1 }}>
    <Typography variant="subtitle1" sx={{ mb: 1.5 }}>Twitter 账户池</Typography>
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={2}
      divider={<Divider orientation="vertical" flexItem sx={{ display: { xs: 'none', sm: 'block' } }} />}
    >
      {accounts.map(account => <CompactAccount key={account.id} account={account} now={now} refresh={onRefresh} />)}
    </Stack>
  </Paper>
}
