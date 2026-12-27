import { useEffect, useState } from 'react'
import { Alert, Box, Button, CircularProgress, MenuItem, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material'
import { readBoothApi } from '../api'
import type { BoothOptions } from '../api'
import { useAuth } from '../../auth/context'
import BoothListView from './BoothListView'
import CorporateBoothListView from './CorporateBoothListView'
import BoothSearchBar from './BoothSearchBar'

const optionsCache = new Map<string, BoothOptions>()

function readCachedOptions(userKey: string | null, eventId: string): BoothOptions | null {
  if (userKey && optionsCache.has(`${userKey}:${eventId}`)) {
    return optionsCache.get(`${userKey}:${eventId}`)!
  }
  return optionsCache.get(`pending:${eventId}`) ?? null
}

function BoothCatalogContent({
  userId,
  isAdmin,
  authLoading,
  prefetchedOptions,
  prefetchedError,
  onEventChange,
  onRetry,
}: {
  userId: string | undefined
  isAdmin: boolean
  authLoading: boolean
  prefetchedOptions: BoothOptions | null
  prefetchedError: string | null
  onEventChange: (nextEventId: string) => void
  onRetry: () => void
}) {
  const [favoritesOnly, setFavoritesOnly] = useState(Boolean(userId))
  const [catalogMode, setCatalogMode] = useState<'circle' | 'corporate'>('circle')

  const modeControl = (
    <ToggleButtonGroup
      size="small"
      exclusive
      value={catalogMode}
      aria-label="切换社团与企业列表"
      onChange={(_event, next: 'circle' | 'corporate' | null) => {
        if (next) setCatalogMode(next)
      }}
      sx={{
        '& .MuiToggleButton-root': {
          py: 0.5,
          px: 1.5,
          fontSize: '0.8125rem',
          lineHeight: 1.4,
          whiteSpace: 'nowrap',
        },
      }}
    >
      <ToggleButton value="circle">社团</ToggleButton>
      <ToggleButton value="corporate">企业</ToggleButton>
    </ToggleButtonGroup>
  )

  const eventControl = Boolean(prefetchedOptions?.events.length) && (
    <TextField
      select
      size="small"
      aria-label="活动"
      value={prefetchedOptions?.event?.eventId ?? ''}
      sx={{ minWidth: 100, '& .MuiInputBase-input': { py: 0.75, fontSize: '0.875rem' } }}
      onChange={event => onEventChange(event.target.value)}
    >
      {prefetchedOptions?.events.map(event => (
        <MenuItem key={event.eventId} value={event.eventId}>
          {event.shortName ?? `C${event.comiket}`}
        </MenuItem>
      ))}
    </TextField>
  )

  const ready = !authLoading && Boolean(prefetchedOptions)

  if (catalogMode === 'corporate') {
    return (
      <Box sx={{ maxWidth: 1680, mx: 'auto', p: { xs: 1.5, md: 2.5 } }}>
        <CorporateBoothListView
          eventControl={eventControl}
          eventId={prefetchedOptions?.event?.eventId}
          modeControl={modeControl}
          favoritesOnly={favoritesOnly}
          onFavoritesOnlyChange={setFavoritesOnly}
        />
      </Box>
    )
  }

  return (
    <Box sx={{ maxWidth: 1680, mx: 'auto', p: { xs: 1.5, md: 2.5 } }}>
      {(!ready || !prefetchedOptions?.event) && (
        <BoothSearchBar
          userId={userId}
          isAdmin={isAdmin}
          favoritesOnly={favoritesOnly}
          onFavoritesOnlyChange={setFavoritesOnly}
          eventControl={eventControl}
          modeControl={modeControl}
          search=""
          onSearchChange={() => {}}
          showSearch={false}
        />
      )}

      {prefetchedError && (
        <Alert severity="error" sx={{ mb: 2 }} action={
          <Button size="small" onClick={onRetry}>重试</Button>
        }>
          {prefetchedError}
        </Alert>
      )}
      {!ready && !prefetchedError && <CircularProgress aria-label="加载活动和筛选项" size={24} />}
      {prefetchedOptions?.warnings.map(warning => (
        <Alert key={warning} severity="warning" sx={{ mb: 1.5 }}>{warning}</Alert>
      ))}

      {ready && prefetchedOptions && (prefetchedOptions.event ? (
        <BoothListView
          key={prefetchedOptions.event.eventId}
          options={prefetchedOptions}
          eventControl={eventControl}
          modeControl={modeControl}
          favoritesOnly={favoritesOnly}
          onFavoritesOnlyChange={setFavoritesOnly}
        />
      ) : (
        <Alert severity="info">
          {isAdmin ? '数据库中还没有 booth 数据，请先在 Crawler 页面采集。' : '暂无活动数据。'}
        </Alert>
      ))}
    </Box>
  )
}

export default function BoothCatalog() {
  const { user, loading } = useAuth()
  const [eventId, setEventId] = useState('')
  const [retry, setRetry] = useState(0)
  const userKey = loading ? null : (user?.id ?? 'anonymous')
  const cacheKey = userKey ? `${userKey}:${eventId}` : `pending:${eventId}`

  const [fetched, setFetched] = useState<{ key: string; options: BoothOptions | null; error: string | null }>(() => {
    const cached = readCachedOptions(null, '')
    return cached ? { key: 'pending:', options: cached, error: null } : { key: '', options: null, error: null }
  })

  useEffect(() => {
    const cached = readCachedOptions(userKey, eventId)
    if (cached && retry === 0) return

    const controller = new AbortController()
    const requestKey = cacheKey
    void readBoothApi<BoothOptions>(`/options${eventId ? `?eventId=${eventId}` : ''}`, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return
        optionsCache.set(requestKey, result)
        if (result.event?.eventId) {
          optionsCache.set(`${userKey ?? 'pending'}:${result.event.eventId}`, result)
        }
        setFetched({ key: requestKey, options: result, error: null })
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        console.error('Booth options failed:', reason)
        setFetched({
          key: requestKey,
          options: null,
          error: reason instanceof Error ? reason.message : '筛选项加载失败',
        })
      })
    return () => controller.abort()
  }, [userKey, cacheKey, eventId, retry])

  const options = readCachedOptions(userKey, eventId)
    ?? (fetched.key === cacheKey || fetched.key === `pending:${eventId}` ? fetched.options : null)
  const error = fetched.key === cacheKey || fetched.key === `pending:${eventId}` ? fetched.error : null

  return (
    <BoothCatalogContent
      key={user?.id ?? 'anonymous'}
      userId={user?.id}
      isAdmin={Boolean(user?.isAdmin)}
      authLoading={loading}
      prefetchedOptions={options}
      prefetchedError={error}
      onEventChange={nextEventId => {
        setEventId(nextEventId)
        setRetry(0)
      }}
      onRetry={() => {
        optionsCache.delete(cacheKey)
        optionsCache.delete(`pending:${eventId}`)
        setFetched({ key: '', options: null, error: null })
        setRetry(value => value + 1)
      }}
    />
  )
}
