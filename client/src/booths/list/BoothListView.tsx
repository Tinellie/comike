import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Alert, Button, Stack, Typography, useMediaQuery, useTheme } from '@mui/material'
import type { BoothListItem, BoothOptions, BoothSummary } from '../api'
import BoothContextMenu from '../BoothContextMenu'
import BoothDetail from '../BoothDetail'
import BoothEditor from '../BoothEditor'
import { useAuth } from '../../auth/context'
import { useGenreText } from '../../genres/context'
import { useShinagaki } from '../../social/shinagakiContext'
import BoothFilterDialog from './filters/BoothFilterDialog'
import BoothLoadMoreFooter from './BoothLoadMoreFooter'
import BoothSearchBar from './BoothSearchBar'
import BoothCardList from './card/BoothCardList'
import MobileFilterBar from './MobileFilterBar'
import BoothTable from './table/BoothTable'
import type { BoothFilterKind, BoothSortColumn, SortDirection } from './types'
import { useBoothListQuery } from './useBoothListQuery'

export interface BoothListViewProps {
  options: BoothOptions
  eventControl: ReactNode
  modeControl?: ReactNode
  favoritesOnly: boolean
  onFavoritesOnlyChange: (checked: boolean) => void
}

export default function BoothListView({
  options,
  eventControl,
  modeControl,
  favoritesOnly,
  onFavoritesOnlyChange,
}: BoothListViewProps) {
  const { user } = useAuth()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
  const { setEventId: setShinagakiEventId } = useShinagaki()

  const activeEventCode = options.event?.code ?? options.event?.eventId
  useEffect(() => {
    setShinagakiEventId(activeEventCode)
  }, [activeEventCode, setShinagakiEventId])

  const genreText = useGenreText(true, options)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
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
    search: debouncedSearch,
    sort,
    direction,
    days,
    halls,
    genres,
    colours,
    colourRevision,
  })

  useEffect(() => {
    const trimmed = search.trim()
    if (!trimmed || trimmed === debouncedSearch.trim()) return
    const timer = window.setTimeout(() => {
      resetPage()
      setDebouncedSearch(search)
    }, 200)
    return () => window.clearTimeout(timer)
  }, [search, debouncedSearch, resetPage])

  const colourFilterActive = colours !== null && availableColours.some(colour => !colours.includes(colour))
  const locationFilterActive = days !== null || halls !== null
  const genreFilterActive = genres !== null
  const hasAnyFilter = locationFilterActive || genreFilterActive || colourFilterActive || Boolean(search.trim())

  function changeSort(column: BoothSortColumn) {
    resetPage()
    if (sort === column) setDirection(value => value === 'asc' ? 'desc' : 'asc')
    else { setSort(column); setDirection('asc') }
  }

  function clearAllFilters() {
    resetPage()
    setSearch('')
    setDebouncedSearch('')
    setDays(null)
    setHalls(null)
    setGenres(null)
    setColours(null)
  }

  return <>
    <BoothSearchBar
      userId={user?.id}
      isAdmin={Boolean(user?.isAdmin)}
      favoritesOnly={favoritesOnly}
      onFavoritesOnlyChange={checked => { resetPage(); onFavoritesOnlyChange(checked) }}
      onColoursSaved={ordered => {
        setAvailableColours(ordered.filter(colour => availableColours.includes(colour)))
        resetPage()
        setColourRevision(value => value + 1)
      }}
      eventControl={eventControl}
      modeControl={modeControl}
      search={search}
      onSearchChange={value => {
        setSearch(value)
        if (!value.trim() && debouncedSearch.trim()) {
          resetPage()
          setDebouncedSearch('')
        }
      }}
    />

    <MobileFilterBar
      isLoggedIn={Boolean(user)}
      sort={sort}
      direction={direction}
      locationFilterActive={locationFilterActive}
      genreFilterActive={genreFilterActive}
      colourFilterActive={colourFilterActive}
      onSortChange={changeSort}
      onOpenFilter={(kind, anchor) => { setFilterKind(kind); setFilterAnchor(anchor) }}
    />

    {completion.error && (
      <Alert severity="error" sx={{ mb: 1.5 }} action={
        <Button size="small" onClick={() => completion.retry(items)}>重试</Button>
      }>
        {completion.error}
      </Alert>
    )}

    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1, minHeight: 28 }}>
      <Typography variant="caption" color="text.secondary">
        已加载 {items.length} / {total}
      </Typography>
      {hasAnyFilter && (
        <Button size="small" onClick={clearAllFilters} sx={{ py: 0, minHeight: 24, fontSize: '0.75rem' }}>
          清除筛选
        </Button>
      )}
    </Stack>

    {isMobile ? (
      <BoothCardList
        items={items}
        loading={loading}
        error={error}
        isLoggedIn={Boolean(user)}
        genreText={genreText}
        onSelectBooth={setSelected}
        onOpenEditor={(booth, anchor) => setEditor({ booth, anchor })}
      />
    ) : (
      <BoothTable
        items={items}
        loading={loading}
        error={error}
        isLoggedIn={Boolean(user)}
        sort={sort}
        direction={direction}
        colourFilterActive={colourFilterActive}
        locationFilterActive={locationFilterActive}
        genreFilterActive={genreFilterActive}
        genreText={genreText}
        onSortChange={changeSort}
        onOpenFilter={(kind, anchor) => { setFilterKind(kind); setFilterAnchor(anchor) }}
        onSelectBooth={setSelected}
        onOpenEditor={(booth, anchor) => setEditor({ booth, anchor })}
        onOpenContextMenu={(booth, left, top) => setContextMenu({ booth, left, top })}
      />
    )}

    <BoothLoadMoreFooter
      sentinelRef={sentinelRef}
      loading={loading}
      error={error}
      hasMore={nextOffset !== null}
      hasItems={items.length > 0}
      onLoadMore={loadMore}
    />

    <BoothFilterDialog
      anchor={filterAnchor}
      kind={filterKind}
      isLoggedIn={Boolean(user)}
      options={options}
      availableColours={availableColours}
      days={days}
      halls={halls}
      genres={genres}
      colours={colours}
      genreText={genreText}
      onKindChange={setFilterKind}
      onDaysChange={values => { resetPage(); setDays(values) }}
      onHallsChange={values => { resetPage(); setHalls(values) }}
      onGenresChange={values => { resetPage(); setGenres(values) }}
      onColoursChange={values => { resetPage(); setColours(values) }}
      onClose={() => setFilterAnchor(null)}
    />

    {editor && user && (
      <BoothEditor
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
      />
    )}

    {contextMenu && user && (
      <BoothContextMenu
        key={`${user.id}:${contextMenu.booth.id}`}
        booth={contextMenu.booth}
        position={contextMenu}
        isAdmin={user.isAdmin}
        onClose={() => setContextMenu(null)}
        onChange={(colour, palette) => {
          setItems(previous => previous.map(item => item.id === contextMenu.booth.id ? { ...item, colour } : item))
          if (colour) setAvailableColours(previous => palette.filter(value => previous.includes(value) || value === colour))
        }}
      />
    )}

    <BoothDetail key={selected?.id ?? 'closed'} booth={selected} onClose={() => setSelected(null)} />
  </>
}
