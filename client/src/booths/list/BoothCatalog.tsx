import { useEffect, useState } from 'react'
import { Alert, Box, Button, CircularProgress, MenuItem, TextField } from '@mui/material'
import { readBoothApi } from '../api'
import type { BoothOptions } from '../api'
import { useAuth } from '../../auth/context'
import BoothListView from './BoothListView'
import BoothSearchBar from './BoothSearchBar'

function BoothCatalogContent() {
  const { user } = useAuth()
  const [options, setOptions] = useState<BoothOptions | null>(null)
  const [eventId, setEventId] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(Boolean(user))
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void readBoothApi<BoothOptions>(`/options${eventId ? `?eventId=${eventId}` : ''}`, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) {
          setOptions(result)
          setError(null)
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          console.error('Booth options failed:', reason)
          setError(reason instanceof Error ? reason.message : '筛选项加载失败')
        }
      })
    return () => controller.abort()
  }, [eventId, retry])

  const eventControl = Boolean(options?.events.length) && (
    <TextField
      select
      size="small"
      aria-label="活动"
      value={options?.event?.eventId ?? ''}
      sx={{ minWidth: 100, '& .MuiInputBase-input': { py: 0.75, fontSize: '0.875rem' } }}
      onChange={event => {
        setOptions(null)
        setError(null)
        setEventId(event.target.value)
      }}
    >
      {options?.events.map(event => (
        <MenuItem key={event.eventId} value={event.eventId}>
          {event.shortName ?? `C${event.comiket}`}
        </MenuItem>
      ))}
    </TextField>
  )

  return (
    <Box sx={{ maxWidth: 1680, mx: 'auto', p: { xs: 1.5, md: 2.5 } }}>
      {!options?.event && (
        <BoothSearchBar
          userId={user?.id}
          isAdmin={Boolean(user?.isAdmin)}
          favoritesOnly={favoritesOnly}
          onFavoritesOnlyChange={setFavoritesOnly}
          eventControl={eventControl}
          search=""
          onSearchChange={() => {}}
          showSearch={false}
        />
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} action={
          <Button size="small" onClick={() => { setError(null); setRetry(value => value + 1) }}>重试</Button>
        }>
          {error}
        </Alert>
      )}
      {!options && !error && <CircularProgress aria-label="加载活动和筛选项" size={24} />}
      {options?.warnings.map(warning => (
        <Alert key={warning} severity="warning" sx={{ mb: 1.5 }}>{warning}</Alert>
      ))}

      {options && (options.event ? (
        <BoothListView
          key={options.event.eventId}
          options={options}
          eventControl={eventControl}
          favoritesOnly={favoritesOnly}
          onFavoritesOnlyChange={setFavoritesOnly}
        />
      ) : (
        <Alert severity="info">
          {user?.isAdmin ? '数据库中还没有 booth 数据，请先在 Crawler 页面采集。' : '暂无活动数据。'}
        </Alert>
      ))}
    </Box>
  )
}

export default function BoothCatalog() {
  const { user, loading } = useAuth()
  return loading
    ? (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress aria-label="加载登录状态" size={24} />
      </Box>
    )
    : <BoothCatalogContent key={user?.id ?? 'anonymous'} />
}
