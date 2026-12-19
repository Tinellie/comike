import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Box, Button, CircularProgress, Stack, Typography } from '@mui/material'
import { useAuth } from '../auth/context'
import { deletePlanShare, fetchHubData, removeReceivedShare, updatePlanShare } from '../hub/api'
import type { HubData, PlanSharePermission } from '../hub/api'
import ReceivedShareGrid from '../hub/ReceivedShareGrid'
import SentShareList from '../hub/SentShareList'

const hubCache = new Map<string, HubData>()

export default function Hub() {
  const { user, loading: authLoading } = useAuth()
  const [loaded, setLoaded] = useState<{ userId: string; data: HubData; error: string | null } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!user) return
    const userId = user.id
    const controller = new AbortController()
    void fetchHubData(controller.signal).then(result => {
      if (!controller.signal.aborted) {
        hubCache.set(userId, result)
        setLoaded({ userId, data: result, error: null })
      }
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        const message = reason instanceof Error ? reason.message : 'Hub 读取失败'
        setLoaded(previous => ({
          userId,
          data: (previous?.userId === userId ? previous.data : null) ?? hubCache.get(userId) ?? { received: [], sent: [] },
          error: message,
        }))
      }
    })
    return () => controller.abort()
  }, [user])

  const data = user
    ? ((loaded?.userId === user.id ? loaded.data : null) ?? hubCache.get(user.id) ?? null)
    : null
  const error = user && loaded?.userId === user.id ? loaded.error : null

  function setUserData(updater: (previous: HubData) => HubData) {
    if (!user) return
    const userId = user.id
    setLoaded(previous => {
      const base = (previous?.userId === userId ? previous.data : null) ?? hubCache.get(userId)
      if (!base) return previous
      const next = updater(base)
      hubCache.set(userId, next)
      return { userId, data: next, error: null }
    })
  }

  async function handleRemoveReceived(shareToken: string) {
    if (!data) return
    const prev = data.received
    setActionError(null)
    setUserData(current => ({ ...current, received: current.received.filter(item => item.shareToken !== shareToken) }))
    try {
      await removeReceivedShare(shareToken)
    } catch (reason) {
      setUserData(current => ({ ...current, received: prev }))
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
    setUserData(current => ({
      ...current,
      sent: current.sent.map(item => item.id === shareId ? { ...item, ...patch } : item),
    }))
    try {
      const updated = await updatePlanShare(shareId, patch)
      setUserData(current => ({
        ...current,
        sent: current.sent.map(item => item.id === shareId ? updated : item),
      }))
    } catch (reason) {
      setUserData(current => ({ ...current, sent: prev }))
      setActionError(reason instanceof Error ? reason.message : '更新分享失败')
    }
  }

  async function handleDeleteSent(shareId: string) {
    if (!data) return
    const prev = data.sent
    setActionError(null)
    setUserData(current => ({ ...current, sent: current.sent.filter(item => item.id !== shareId) }))
    try {
      await deletePlanShare(shareId)
    } catch (reason) {
      setUserData(current => ({ ...current, sent: prev }))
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
