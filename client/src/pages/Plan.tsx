import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Box, Button, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material'
import { useAuth } from '../auth/context'
import { readBoothApi } from '../booths/api'
import type { BoothOptions } from '../booths/api'
import { useShinagaki } from '../social/shinagakiContext'
import { fetchCurrentPlan, fetchSharedPlan, fetchUserPlan, generatePlanFromRoute } from '../plans/api'
import type { PlanData } from '../plans/api'
import PlanList from '../plans/PlanList'

export default function Plan() {
  const { user, loading: authLoading } = useAuth()
  const { setEventId: setShinagakiEventId } = useShinagaki()
  const { shareToken, username } = useParams<{ shareToken?: string; username?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()

  const [daysInfo, setDaysInfo] = useState<BoothOptions | null>(null)
  const [daysError, setDaysError] = useState<string | null>(null)
  const [eventId, setEventId] = useState(searchParams.get('eventId') ?? '')
  const [weekday, setWeekday] = useState(searchParams.get('weekday') ?? '')

  const [loaded, setLoaded] = useState<{ key: string; plan: PlanData | null; error: string | null } | null>(null)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)

  const isShareMode = Boolean(shareToken)
  const isUserMode = Boolean(username)

  const requestKey = isShareMode
    ? `share:${shareToken}`
    : !authLoading && (isUserMode || Boolean(user)) && eventId && weekday
      ? (isUserMode ? `user:${username}:${eventId}:${weekday}` : `self:${user!.id}:${eventId}:${weekday}`)
      : null

  useEffect(() => {
    if (isShareMode) return
    const controller = new AbortController()
    const query = eventId ? `?${new URLSearchParams({ eventId })}` : ''
    void readBoothApi<BoothOptions>(`/options${query}`, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setDaysInfo(result)
      setDaysError(null)
      const nextEventId = result.event?.eventId ?? ''
      const nextWeekday = result.days.some(d => d.weekday === weekday)
        ? weekday
        : (result.days[0]?.weekday ?? '')
      if (nextEventId && nextEventId !== eventId) setEventId(nextEventId)
      if (nextWeekday && nextWeekday !== weekday) setWeekday(nextWeekday)
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      setDaysError(reason instanceof Error ? reason.message : '活动日期读取失败')
    })
    return () => controller.abort()
  }, [isShareMode, eventId, weekday])

  const currentLoaded = requestKey && loaded?.key === requestKey ? loaded : null
  const plan = currentLoaded?.plan ?? null
  const loading = Boolean(requestKey) && currentLoaded === null
  const error = syncError ?? currentLoaded?.error ?? null

  useEffect(() => {
    const activeEvent = daysInfo?.event?.code ?? plan?.eventId ?? eventId
    if (activeEvent) setShinagakiEventId(activeEvent)
  }, [daysInfo, plan?.eventId, eventId, setShinagakiEventId])

  useEffect(() => {
    if (!requestKey) return
    const controller = new AbortController()
    const request = isShareMode
      ? fetchSharedPlan(shareToken!, controller.signal)
      : isUserMode
        ? fetchUserPlan(username!, eventId, weekday, controller.signal)
        : fetchCurrentPlan(eventId, weekday, controller.signal)

    void request.then(data => {
      if (!controller.signal.aborted) setLoaded({ key: requestKey, plan: data, error: null })
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        setLoaded({ key: requestKey, plan: null, error: reason instanceof Error ? reason.message : 'Plan 读取失败' })
      }
    })
    return () => controller.abort()
  }, [requestKey, isShareMode, shareToken, isUserMode, username, eventId, weekday])

  function changeEvent(nextEventId: string) {
    setSyncError(null)
    setEventId(nextEventId)
    setWeekday('')
    setSearchParams({ eventId: nextEventId }, { replace: true })
  }

  function changeWeekday(nextWeekday: string) {
    setSyncError(null)
    setWeekday(nextWeekday)
    if (eventId) setSearchParams({ eventId, weekday: nextWeekday }, { replace: true })
  }

  async function syncFromRoute() {
    if (!eventId || !weekday || !requestKey) return
    setSyncing(true)
    setSyncError(null)
    try {
      const generated = await generatePlanFromRoute(eventId, weekday)
      setLoaded({ key: requestKey, plan: generated, error: null })
    } catch (reason) {
      setSyncError(reason instanceof Error ? reason.message : '同步路线失败')
    } finally {
      setSyncing(false)
    }
  }

  const events = daysInfo?.events ?? []
  const days = daysInfo?.days ?? []

  return <Box sx={{ maxWidth: 1400, mx: 'auto', p: { xs: 1.5, md: 3 } }}>
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 2 }}>
      <Typography variant="h5" component="h1" sx={{ mr: 1 }}>
        {isShareMode ? 'Plan（分享）' : isUserMode ? `${username} 的 Plan` : 'Plan'}
      </Typography>

      {!isShareMode && events.length > 0 && (
        <TextField
          select
          size="small"
          label="活动"
          value={eventId}
          onChange={e => changeEvent(e.target.value)}
          sx={{ minWidth: 110 }}
        >
          {events.map(ev => <MenuItem key={ev.eventId} value={ev.eventId}>{ev.shortName ?? ev.code ?? `C${ev.comiket}`}</MenuItem>)}
        </TextField>
      )}

      {!isShareMode && days.length > 0 && (
        <TextField
          select
          size="small"
          label="日期"
          value={weekday}
          onChange={e => changeWeekday(e.target.value)}
          sx={{ minWidth: 110 }}
        >
          {days.map(day => <MenuItem key={day.weekday} value={day.weekday}>{day.label}</MenuItem>)}
        </TextField>
      )}

      {!isShareMode && !isUserMode && user && eventId && weekday && (
        <Button size="small" variant="outlined" disabled={syncing} onClick={() => { void syncFromRoute() }} sx={{ ml: 'auto' }}>
          {syncing ? '同步中…' : plan ? '从地图路线更新' : '从地图路线生成'}
        </Button>
      )}
    </Stack>

    {daysError && <Alert severity="error" sx={{ mb: 2 }}>{daysError}</Alert>}
    {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

    {!isShareMode && !isUserMode && !authLoading && !user && (
      <Alert severity="info" action={<Button component={Link} to="/login" size="small">登录</Button>}>
        登录后即可生成和编辑个人 Plan。
      </Alert>
    )}

    {loading && (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress size={28} aria-label="加载 Plan" />
      </Box>
    )}

    {!loading && !error && !plan && (isShareMode || isUserMode || user) && (
      <Stack spacing={1.5} sx={{ alignItems: 'center', py: 6 }}>
        <Typography color="text.secondary">该日期尚未生成 Plan</Typography>
        {!isShareMode && !isUserMode && (
          <Stack direction="row" spacing={1}>
            <Button variant="contained" size="small" component={Link} to="/map">前往 Map 规划路线</Button>
            {eventId && weekday && (
              <Button size="small" disabled={syncing} onClick={() => { void syncFromRoute() }}>从已有路线生成</Button>
            )}
          </Stack>
        )}
      </Stack>
    )}

    {!loading && plan && (
      <PlanList
        plan={plan}
        onPlanChange={updater => setLoaded(previous => previous?.plan ? { ...previous, plan: updater(previous.plan) } : previous)}
      />
    )}
  </Box>
}
