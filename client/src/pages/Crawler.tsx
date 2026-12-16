import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Box, Button, Stack, Typography } from '@mui/material'
import LoginWindow from '../components/RemoteLoginWindow'
import { remoteApi } from '../components/remoteApi'
import CrawlerProgressSection from './crawler/CrawlerProgressSection'
import CrawlerResetDialog from './crawler/CrawlerResetDialog'
import MapOrganizationCard from './crawler/MapOrganizationCard'
import type { CrawlerStatus, OrganizationStatus } from './crawler/types'

function api<T>(path: string, body?: unknown, signal?: AbortSignal) {
  return remoteApi<T>('/api/crawler', path, body, signal)
}

export default function Crawler() {
  const [status, setStatus] = useState<CrawlerStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [loginOpening, setLoginOpening] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetConfirmation, setResetConfirmation] = useState('')
  const [organization, setOrganization] = useState<OrganizationStatus | null>(null)
  const [organizationError, setOrganizationError] = useState<string | null>(null)
  const previousLoginOpen = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      const organizationRequest = api<OrganizationStatus>('organization', undefined, controller.signal).then(result => {
        if (controller.signal.aborted) return
        if (!result) throw new Error('地图整理状态为空')
        setOrganization(result); setOrganizationError(null)
      }).catch((reason: unknown) => {
        if (controller.signal.aborted) return
        console.error('Map organization status failed:', reason)
        setOrganizationError(reason instanceof Error ? reason.message : '地图整理状态读取失败')
      })
      try {
        const result = await api<CrawlerStatus>('status', undefined, controller.signal)
        if (!result) throw new Error('状态接口返回了空内容')
        if (controller.signal.aborted) return
        setStatus(result)
        const needsLoginWindow = result.login.open || Boolean(result.login.error)
        if (needsLoginWindow && !previousLoginOpen.current) setLoginOpen(true)
        previousLoginOpen.current = needsLoginWindow
        if (result.login.error) setLoginError(result.login.error)
        setStatusError(null)
      } catch (reason) {
        if (controller.signal.aborted) return
        console.error('Crawler status failed:', reason)
        setStatusError(reason instanceof Error ? reason.message : '采集状态加载失败')
      }
      await organizationRequest
      if (!controller.signal.aborted) timer = setTimeout(() => { void poll() }, 1500)
    }
    void poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [])

  async function action(path: string, body: unknown = {}) {
    setBusy(true); setNotice(null); setError(null)
    try {
      const result = await api<{ message?: string }>(path, body)
      if (result?.message) setNotice(result.message)
      if (path === 'reset') {
        setResetOpen(false)
        setResetConfirmation('')
        const current = await api<CrawlerStatus>('status')
        if (current) setStatus(current)
      }
      if (path === 'login/open') setLoginOpen(true)
      if (path === 'organize' || path === 'reset') {
        const current = await api<OrganizationStatus>('organization')
        if (current) { setOrganization(current); setOrganizationError(null) }
      }
    } catch (reason) {
      console.error('Crawler action failed:', reason)
      setError(reason instanceof Error ? reason.message : '操作失败')
    } finally { setBusy(false) }
  }

  async function openLogin() {
    setLoginOpen(true); setLoginOpening(true); setLoginError(null)
    try { await api('login/open', {}) } catch (reason) {
      console.error('Remote login opening failed:', reason)
      setLoginError(reason instanceof Error ? reason.message : '登录窗口打开失败')
    } finally { setLoginOpening(false) }
  }

  const loginConfirmed = useCallback(() => {
    setLoginOpen(false)
    setLoginError(null)
    setNotice('网站登录成功，等待中的任务会自动继续')
  }, [])

  const active = Boolean(organization?.organizing) || ['listing', 'details', 'waiting_login', 'stopping', 'resetting'].includes(status?.status ?? '')

  return <Box sx={{ maxWidth: 1050, mx: 'auto', p: 3 }}>
    <Stack spacing={3}>
      <Typography variant="h4">爬虫 Dashboard</Typography>
      <Alert severity="warning">
        本页面仅供管理员使用，管理员共享此采集会话。个人 Circle.ms 收藏请使用“Import”页面，不要在此页面登录个人收藏账号。
      </Alert>
      {error && <Alert severity="error">{error}</Alert>}
      {statusError && <Alert severity="error">{statusError}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}

      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Button disabled={busy || active} onClick={() => { void action('initialize') }}>初始化数据库</Button>
        <Button variant="contained" disabled={busy || active} onClick={() => { void action('start') }}>开始采集</Button>
        <Button disabled={busy || active || !status?.id} onClick={() => { void action('start', { resume: true }) }}>继续 / 重试失败项</Button>
        <Button disabled={busy || active} onClick={() => { void action('start', { refreshList: true }) }}>刷新列表并采集</Button>
        <Button color="warning" disabled={busy || !active || ['stopping', 'resetting'].includes(status?.status ?? '')} onClick={() => { void action('stop') }}>停止</Button>
        <Button disabled={loginOpening} onClick={() => { void openLogin() }}>打开登录窗口</Button>
        <Button disabled={busy || active} onClick={() => { void action('login/clear') }}>清除登录会话</Button>
        <Button color="error" disabled={busy || active || !status || Boolean(statusError)} onClick={() => { setResetConfirmation(''); setResetOpen(true) }}>清空数据和图片</Button>
      </Stack>

      <MapOrganizationCard
        organization={organization}
        error={organizationError}
        disabled={busy || active}
        onOrganize={kind => { void action('organize', { kind }) }}
      />

      <CrawlerProgressSection status={status} active={active} />
    </Stack>

    <CrawlerResetDialog
      open={resetOpen}
      confirmation={resetConfirmation}
      busy={busy}
      active={active}
      error={error}
      onChangeConfirmation={setResetConfirmation}
      onConfirm={() => { void action('reset', { confirmation: resetConfirmation }) }}
      onClose={() => setResetOpen(false)}
    />

    {loginOpen && <LoginWindow
      basePath="/api/crawler" open opening={loginOpening || Boolean(status?.login.opening)} openingError={loginError}
      onRetry={() => { void openLogin() }} onClose={() => setLoginOpen(false)} onConfirmed={loginConfirmed}
    />}
  </Box>
}
