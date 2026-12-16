import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Alert, Box, Button, CircularProgress, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography,
} from '@mui/material'
import { readBoothApi } from './api'
import type { BoothListItem, BoothOptions, BoothSummary } from './api'
import BoothContextMenu from './BoothContextMenu'
import BoothDetail from './BoothDetail'
import BoothEditor from './BoothEditor'
import ColourPreferences from './ColourPreferences'
import { useAuth } from '../auth/context'
import { useGenreText } from '../genres/context'
import { useShinagaki } from '../social/shinagakiContext'
import BoothFilterPopover from './list/BoothFilterPopover'
import BoothLoadMoreFooter from './list/BoothLoadMoreFooter'
import BoothToolbar, { BoothHeader } from './list/BoothToolbar'
import BoothTable from './list/table/BoothTable'
import type { BoothFilterKind, BoothSortColumn, SortDirection } from './list/types'
import { useBoothListQuery } from './list/useBoothListQuery'

function BoothListContent({ options, eventControl, favoritesOnly, onFavoritesOnlyChange }: {
  options: BoothOptions
  eventControl: ReactNode
  favoritesOnly: boolean
  onFavoritesOnlyChange: (checked: boolean) => void
}) {
  const { user } = useAuth()
  const { setEventId: setShinagakiEventId } = useShinagaki()
  const activeEventCode = options.event?.code ?? options.event?.eventId
  useEffect(() => {
    setShinagakiEventId(activeEventCode)
  }, [activeEventCode, setShinagakiEventId])

  const genreText = useGenreText(true, options)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<BoothSortColumn>('location')
  const [direction, setDirection] = useState<SortDirection>('asc')
  const [days, setDays] = useState<string[] | null>(null)
  const [halls, setHalls] = useState<string[] | null>(null)
  const [genres, setGenres] = useState<(string | null)[] | null>(null)
  const [availableColours, setAvailableColours] = useState(options.colours)
  const [colourRevision, setColourRevision] = useState(0)
  const [colours, setColours] = useState<(string | null)[] | null>(null)
  const [filterKind, setFilterKind] = useState<BoothFilterKind>('location')
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null)
  const [selected, setSelected] = useState<BoothSummary | null>(null)
  const [editor, setEditor] = useState<{ booth: BoothListItem; anchor: HTMLElement } | null>(null)
  const [contextMenu, setContextMenu] = useState<{ booth: BoothListItem; left: number; top: number } | null>(null)

  const {
    items, setItems, total, nextOffset, loading, error, sentinelRef, loadMore, resetPage, completion,
  } = useBoothListQuery({
    eventId: options.event!.eventId,
    userId: user?.id,
    isLoggedIn: Boolean(user),
    favoritesOnly,
    search,
    sort,
    direction,
    days,
    halls,
    genres,
    colours,
    colourRevision,
  })

  function changeSort(column: BoothSortColumn) {
    resetPage()
    if (sort === column) setDirection(value => value === 'asc' ? 'desc' : 'asc')
    else { setSort(column); setDirection('asc') }
  }

  return <>
    <BoothToolbar
      userId={user?.id}
      favoritesOnly={favoritesOnly}
      onFavoritesOnlyChange={checked => { resetPage(); onFavoritesOnlyChange(checked) }}
      onColoursSaved={ordered => {
        setAvailableColours(ordered.filter(colour => availableColours.includes(colour)))
        resetPage()
        setColourRevision(value => value + 1)
      }}
      eventControl={eventControl}
      search={search}
      onSearchChange={value => {
        if (value.trim() !== search.trim()) resetPage()
        setSearch(value)
      }}
    />

    {completion.error && <Alert severity="error" sx={{ mb: 1.5 }} action={
      <Button size="small" onClick={() => completion.retry(items)}>重试</Button>
    }>{completion.error}</Alert>}

    <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
      已加载 {items.length} / {total} 个社团 · 向下滚动加载更多 · 点击社团查看详情
    </Typography>

    <BoothTable
      items={items}
      loading={loading}
      error={error}
      isLoggedIn={Boolean(user)}
      sort={sort}
      direction={direction}
      colourFilterActive={colours !== null && availableColours.some(colour => !colours.includes(colour))}
      locationFilterActive={days !== null || halls !== null}
      genreFilterActive={genres !== null}
      genreText={genreText}
      onSortChange={changeSort}
      onOpenFilter={(kind, anchor) => { setFilterKind(kind); setFilterAnchor(anchor) }}
      onSelectBooth={setSelected}
      onOpenEditor={(booth, anchor) => setEditor({ booth, anchor })}
      onOpenContextMenu={(booth, left, top) => setContextMenu({ booth, left, top })}
    />

    <BoothLoadMoreFooter
      sentinelRef={sentinelRef}
      loading={loading}
      error={error}
      hasMore={nextOffset !== null}
      hasItems={items.length > 0}
      onLoadMore={loadMore}
    />

    <BoothFilterPopover
      anchor={filterAnchor}
      kind={filterKind}
      options={options}
      availableColours={availableColours}
      days={days}
      halls={halls}
      genres={genres}
      colours={colours}
      genreText={genreText}
      onDaysChange={values => { resetPage(); setDays(values) }}
      onHallsChange={values => { resetPage(); setHalls(values) }}
      onGenresChange={values => { resetPage(); setGenres(values) }}
      onColoursChange={values => { resetPage(); setColours(values) }}
      onClose={() => setFilterAnchor(null)}
    />

    {editor && user && <BoothEditor
      key={`${user.id}:${editor.booth.id}`}
      booth={editor.booth}
      anchor={editor.anchor}
      isAdmin={user.isAdmin}
      onChange={(patch, palette) => {
        setItems(previous => previous.map(item => item.id === editor.booth.id ? { ...item, ...patch } : item))
        setEditor(previous => previous ? { ...previous, booth: { ...previous.booth, ...patch } } : null)
        if (patch.colour) setAvailableColours(previous => palette.filter(colour => previous.includes(colour) || colour === patch.colour))
      }}
      onClose={() => setEditor(null)}
    />}

    {contextMenu && user && <BoothContextMenu
      key={`${user.id}:${contextMenu.booth.id}`}
      booth={contextMenu.booth}
      position={contextMenu}
      isAdmin={user.isAdmin}
      onClose={() => setContextMenu(null)}
      onChange={(colour, palette) => {
        setItems(previous => previous.map(item => item.id === contextMenu.booth.id ? { ...item, colour } : item))
        if (colour) setAvailableColours(previous => palette.filter(value => previous.includes(value) || value === colour))
      }}
    />}

    <BoothDetail key={selected?.id ?? 'closed'} booth={selected} onClose={() => setSelected(null)} />
  </>
}

function BoothCatalog() {
  const { user } = useAuth()
  const [options, setOptions] = useState<BoothOptions | null>(null)
  const [eventId, setEventId] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(Boolean(user))
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    void readBoothApi<BoothOptions>(`/options${eventId ? `?eventId=${eventId}` : ''}`, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setOptions(result); setError(null) } })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          console.error('Booth options failed:', reason)
          setError(reason instanceof Error ? reason.message : '筛选项加载失败')
        }
      })
    return () => controller.abort()
  }, [eventId, retry])

  const eventControl = Boolean(options?.events.length) && <TextField
    select
    size="small"
    label="活动"
    value={options?.event?.eventId ?? ''}
    sx={{ minWidth: 120 }}
    onChange={event => { setOptions(null); setError(null); setEventId(event.target.value) }}
  >
    {options?.events.map(event => <MenuItem key={event.eventId} value={event.eventId}>
      {event.shortName ?? `C${event.comiket}`}
    </MenuItem>)}
  </TextField>

  return <Box sx={{ maxWidth: 1700, mx: 'auto', p: { xs: 1.5, md: 3 } }}>
    {!options?.event && <BoothHeader>
      {user && <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        <FormControlLabel
          label="仅收藏"
          control={<Switch size="small" checked={favoritesOnly} onChange={(_event, checked) => setFavoritesOnly(checked)} />}
        />
        <ColourPreferences />
      </Stack>}
      {eventControl}
    </BoothHeader>}

    {error && <Alert severity="error" action={<Button onClick={() => { setError(null); setRetry(value => value + 1) }}>重试</Button>}>{error}</Alert>}
    {!options && !error && <CircularProgress aria-label="加载活动和筛选项" size={24} />}
    {options?.warnings.map(warning => <Alert key={warning} severity="warning" sx={{ mb: 2 }}>{warning}</Alert>)}

    {options && (options.event
      ? <BoothListContent
        key={options.event.eventId}
        options={options}
        eventControl={eventControl}
        favoritesOnly={favoritesOnly}
        onFavoritesOnlyChange={setFavoritesOnly}
      />
      : <Alert severity="info">数据库中还没有 booth 数据，请先在爬虫 Dashboard 采集。</Alert>)}
  </Box>
}

export default function BoothList() {
  const { user, loading } = useAuth()
  return loading
    ? <CircularProgress aria-label="加载登录状态" size={24} />
    : <BoothCatalog key={user?.id ?? 'anonymous'} />
}
