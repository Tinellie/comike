import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material'
import { useAuth } from '../auth/context'
import { deletePlanShare, fetchHubData, removeReceivedShare, updatePlanShare } from '../hub/api'
import type { HubData, PlanSharePermission } from '../hub/api'
import ReceivedShareGrid from '../hub/ReceivedShareGrid'
import SentShareList from '../hub/SentShareList'

export default function Hub() {
  const { user, loading: authLoading } = useAuth()
  const [data, setData] = useState<HubData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    void fetchHubData(controller.signal).then(result => {
      if (!controller.signal.aborted) {
        setData(result)
        setError(null)
      }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : 'Hub 读取失败')
      }
    })
    return () => controller.abort()
  }, [user])

  async function handleRemoveReceived(shareToken: string) {
    if (!data) return
    const prev = data.received
    setActionError(null)
    setData({ ...data, received: prev.filter(item => item.shareToken !== shareToken) })
    try {
      await removeReceivedShare(shareToken)
    } catch (reason) {
      setData(current => current ? { ...current, received: prev } : current)
      setActionError(reason instanceof Error ? reason.message : '移除记录失败')
    }
  }

  async function handleUpdateSent(
    shareId: string,
    patch: { name?: string; permission?: PlanSharePermission; active?: boolean },
  ) {
    if (!data) return
    const prev = data.sent
    setActionError(null)
    setData({
      ...data,
      sent: prev.map(item => item.id === shareId ? { ...item, ...patch } : item),
    })
    try {
      const updated = await updatePlanShare(shareId, patch)
      setData(current => current ? {
        ...current,
        sent: current.sent.map(item => item.id === shareId ? updated : item),
      } : current)
    } catch (reason) {
      setData(current => current ? { ...current, sent: prev } : current)
      setActionError(reason instanceof Error ? reason.message : '更新分享失败')
    }
  }

  async function handleDeleteSent(shareId: string) {
    if (!data) return
    const prev = data.sent
    setActionError(null)
    setData({ ...data, sent: prev.filter(item => item.id !== shareId) })
    try {
      await deletePlanShare(shareId)
    } catch (reason) {
      setData(current => current ? { ...current, sent: prev } : current)
      setActionError(reason instanceof Error ? reason.message : '删除分享失败')
    }
  }

  const loading = Boolean(user) && data === null && error === null

  return (
    <Box sx={{ maxWidth: 1200, mx: 'auto', p: { xs: 1.5, md: 3 } }}>
      <Typography variant="h6" component="h1" sx={{ fontWeight: 700, mb: 2 }}>
        Hub
      </Typography>

      {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}
      {actionError && (
        <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setActionError(null)}>
          {actionError}
        </Alert>
      )}

      {!authLoading && !user && (
        <Alert severity="info" action={<Button component={Link} to="/login" size="small">登录</Button>}>
          登录后可查看和管理分享记录。
        </Alert>
      )}

      {loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
          <CircularProgress size={28} aria-label="加载 Hub" />
        </Box>
      )}

      {!loading && user && data && (
        <Stack spacing={3}>
          <Box component="section">
            <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1, fontWeight: 700 }}>
              我收到的分享
            </Typography>
            <ReceivedShareGrid
              items={data.received}
              onRemove={token => { void handleRemoveReceived(token) }}
            />
          </Box>

          <Box component="section">
            <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1, fontWeight: 700 }}>
              我发出的分享
            </Typography>
            <SentShareList
              items={data.sent}
              onUpdate={(id, patch) => { void handleUpdateSent(id, patch) }}
              onDelete={id => { void handleDeleteSent(id) }}
              onCopyError={setActionError}
            />
          </Box>
        </Stack>
      )}
    </Box>
  )
}
