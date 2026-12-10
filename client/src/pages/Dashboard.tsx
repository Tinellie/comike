import { useCallback, useEffect, useState } from 'react'
import { Alert, Paper, Stack, Typography } from '@mui/material'
import Activity from './Activity'
import { adminRequest, adminUpdate } from '../social/twitterAccounts'
import type {
  TwitterAccountStatus, TwitterApiIoCreditStatus, TwitterApiIoMetrics, TwitterApiIoMetricsRange,
} from '../social/twitterAccounts'
import { useAuth } from '../auth/context'
import ApiMetricsCard from './dashboard/ApiMetricsCard'
import CreditCard from './dashboard/CreditCard'
import TwitterAccountPoolCard from './dashboard/TwitterAccountPoolCard'
import UserPermissionsCard from './dashboard/UserPermissionsCard'
import type { DashboardUser } from './dashboard/UserPermissionsCard'

export default function Dashboard() {
  const { user } = useAuth()
  const [accounts, setAccounts] = useState<TwitterAccountStatus[]>([])
  const [creditStatus, setCreditStatus] = useState<TwitterApiIoCreditStatus | null>(null)
  const [range, setRange] = useState<TwitterApiIoMetricsRange>('24h')
  const [metrics, setMetrics] = useState<TwitterApiIoMetrics | null>(null)
  const [users, setUsers] = useState<DashboardUser[]>([])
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
          adminRequest<DashboardUser[]>('/users'),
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
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ permissionLevel }),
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
      <TwitterAccountPoolCard accounts={accounts} now={now} onRefresh={refresh} />
      <CreditCard status={creditStatus} />
    </Stack>
    <ApiMetricsCard provider={creditStatus?.provider} range={range} metrics={metrics} onRangeChange={setRange} />
    <UserPermissionsCard users={users} currentUserId={user?.id} onChangeLevel={(id, level) => { void setLevel(id, level) }} />
    <Paper variant="outlined"><Activity /></Paper>
  </Stack>
}
