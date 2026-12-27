import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button, Stack, Typography } from '@mui/material'
import { useAuth } from '../../auth/context'
import FavoriteColourMenu from '../../map/booth/FavoriteColourMenu'
import { requestColours } from '../colourApi'
import type { ColourPriority } from '../colourApi'
import { fetchCorporateBooths, fetchCorporateFavorites, saveCorporateBoothFavorite } from '../corporateApi'
import type { CorporateBoothFavorite, CorporateBoothSummary } from '../corporateApi'
import CorporateBoothDetail from '../CorporateBoothDetail'
import BoothLoadMoreFooter from './BoothLoadMoreFooter'
import BoothSearchBar from './BoothSearchBar'
import CorporateBoothTable from './table/CorporateBoothTable'
import type { CorporateBoothListItem, CorporateBoothSortColumn } from './table/CorporateBoothTable'
import type { SortDirection } from './types'

export interface CorporateBoothListViewProps {
  eventControl: ReactNode
  eventId?: string
  modeControl?: ReactNode
  favoritesOnly: boolean
  onFavoritesOnlyChange: (checked: boolean) => void
}

export default function CorporateBoothListView({
  eventControl,
  eventId,
  modeControl,
  favoritesOnly,
  onFavoritesOnlyChange,
}: CorporateBoothListViewProps) {
  const { user } = useAuth()
  const userId = user?.id
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const [boothsState, setBoothsState] = useState<{
    key: string
    rows: CorporateBoothSummary[]
    error: string | null
  } | null>(null)
  const [retry, setRetry] = useState(0)
  const queryKey = `${eventId ?? ''}:${retry}`
  const [favState, setFavState] = useState<{
    userId: string
    map: Map<string, { colour: string | null; memo: string }>
  } | null>(null)
  const [colourConfig, setColourConfig] = useState<{ colours: ColourPriority[]; error?: string } | null>(null)
  const [colourAttempt, setColourAttempt] = useState(0)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<CorporateBoothSortColumn>('number')
  const [direction, setDirection] = useState<SortDirection>('asc')
  const [selected, setSelected] = useState<{ id: string; label: string } | null>(null)
  const [contextMenu, setContextMenu] = useState<{
    booth: CorporateBoothListItem
    left: number
    top: number
    saving?: boolean
    error?: string
  } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void fetchCorporateBooths(controller.signal, eventId)
      .then(rows => {
        if (!controller.signal.aborted) {
          setBoothsState({ key: queryKey, rows, error: null })
        }
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setBoothsState({
            key: queryKey,
            rows: [],
            error: reason instanceof Error ? reason.message : '企业摊位列表加载失败',
          })
        }
      })
    return () => controller.abort()
  }, [eventId, queryKey])

  const currentBooths = boothsState?.key === queryKey ? boothsState : null
  const booths = currentBooths && !currentBooths.error ? currentBooths.rows : null
  const loadError = currentBooths?.error ?? null

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    void fetchCorporateFavorites(controller.signal)
      .then((rows: CorporateBoothFavorite[]) => {
        if (controller.signal.aborted) return
        const next = new Map<string, { colour: string | null; memo: string }>()
        for (const row of rows) {
          next.set(row.boothId, { colour: row.colour, memo: row.memo })
          if (row.boothNumber) next.set(row.boothNumber, { colour: row.colour, memo: row.memo })
        }
        setFavState({ userId, map: next })
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) console.warn('Corporate favorites loading failed:', reason)
      })
    return () => controller.abort()
  }, [userId])

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    void requestColours(controller.signal)
      .then(colours => {
        if (!controller.signal.aborted) setColourConfig({ colours })
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setColourConfig({ colours: [], error: reason instanceof Error ? reason.message : '颜色配置加载失败' })
        }
      })
    return () => controller.abort()
  }, [userId, colourAttempt])

  const favMap = useMemo(
    () => (userId && favState?.userId === userId ? favState.map : null),
    [userId, favState],
  )

  const handleFavoriteChange = useCallback((boothId: string, boothNumber: string, colour: string | null, memo?: string) => {
    if (!userId) return
    setFavState(prev => {
      const next = new Map(prev?.userId === userId ? prev.map : undefined)
      const prevEntry = next.get(boothId) ?? next.get(boothNumber) ?? { colour: null, memo: '' }
      const updated = { colour, memo: memo !== undefined ? memo : prevEntry.memo }
      next.set(boothId, updated)
      if (boothNumber) next.set(boothNumber, updated)
      return { userId, map: next }
    })
  }, [userId])

  const items = useMemo<CorporateBoothListItem[]>(() => {
    const query = search.trim().toLowerCase()
    const merged: CorporateBoothListItem[] = (booths ?? []).map(b => {
      const fav = favMap?.get(b.id) ?? favMap?.get(b.booth_number)
      return {
        ...b,
        colour: fav?.colour ?? null,
        memo: fav?.memo ?? '',
      }
    })
    const filtered = merged.filter(b => {
      if (favoritesOnly && userId && !b.colour) return false
      if (!query) return true
      return (
        b.booth_name.toLowerCase().includes(query)
        || b.booth_number.toLowerCase().includes(query)
        || b.id.toLowerCase().includes(query)
        || (b.description?.toLowerCase().includes(query) ?? false)
        || b.memo.toLowerCase().includes(query)
      )
    })
    const sign = direction === 'asc' ? 1 : -1
    const colourOrder = new Map((colourConfig?.colours ?? []).map((entry, idx) => [entry.colour, idx]))
    return [...filtered].sort((a, b) => {
      if (sort === 'name') return a.booth_name.localeCompare(b.booth_name) * sign
      if (sort === 'colour') {
        const ai = a.colour ? (colourOrder.get(a.colour) ?? Number.MAX_SAFE_INTEGER - 1) : Number.MAX_SAFE_INTEGER
        const bi = b.colour ? (colourOrder.get(b.colour) ?? Number.MAX_SAFE_INTEGER - 1) : Number.MAX_SAFE_INTEGER
        if (ai !== bi) return (ai - bi) * sign
      }
      const an = Number.parseInt(a.booth_number, 10)
      const bn = Number.parseInt(b.booth_number, 10)
      if (Number.isFinite(an) && Number.isFinite(bn) && an !== bn) return (an - bn) * sign
      return a.booth_number.localeCompare(b.booth_number) * sign
    })
  }, [booths, favMap, favoritesOnly, userId, search, sort, direction, colourConfig])

  function changeSort(column: CorporateBoothSortColumn) {
    if (sort === column) setDirection(value => (value === 'asc' ? 'desc' : 'asc'))
    else {
      setSort(column)
      setDirection('asc')
    }
  }

  async function chooseContextColour(colour: string | null) {
    if (!contextMenu || contextMenu.saving) return
    const pending = { ...contextMenu, saving: true, error: undefined }
    setContextMenu(pending)
    try {
      const saved = await saveCorporateBoothFavorite(contextMenu.booth.id, { colour })
      handleFavoriteChange(saved.boothId, contextMenu.booth.booth_number, saved.colour, saved.memo)
      setContextMenu(menu => (menu === pending ? null : menu))
    } catch (reason) {
      setContextMenu(menu => (
        menu === pending
          ? { ...contextMenu, error: reason instanceof Error ? reason.message : '收藏颜色保存失败' }
          : menu
      ))
    }
  }

  return (
    <>
      <BoothSearchBar
        userId={userId}
        isAdmin={Boolean(user?.isAdmin)}
        favoritesOnly={favoritesOnly}
        onFavoritesOnlyChange={onFavoritesOnlyChange}
        onColoursSaved={() => setColourAttempt(v => v + 1)}
        eventControl={eventControl}
        modeControl={modeControl}
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder={userId ? '搜索企业名、番号、ID、出展内容、Memo' : '搜索企业名、番号、ID、出展内容'}
      />

      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1, minHeight: 28 }}>
        <Typography variant="caption" color="text.secondary">
          已加载 {items.length} / {items.length}
        </Typography>
        {Boolean(search.trim()) && (
          <Button size="small" onClick={() => setSearch('')} sx={{ py: 0, minHeight: 24, fontSize: '0.75rem' }}>
            清除筛选
          </Button>
        )}
      </Stack>

      <CorporateBoothTable
        items={items}
        loading={!booths && !loadError}
        error={loadError}
        isLoggedIn={Boolean(userId)}
        sort={sort}
        direction={direction}
        onSortChange={changeSort}
        onSelectBooth={booth => setSelected({ id: booth.id, label: booth.booth_number })}
        onOpenContextMenu={(booth, left, top) => setContextMenu({ booth, left, top })}
      />

      <BoothLoadMoreFooter
        sentinelRef={sentinelRef}
        loading={!booths && !loadError}
        error={loadError}
        hasMore={false}
        hasItems={items.length > 0}
        onLoadMore={() => setRetry(v => v + 1)}
      />

      {contextMenu && (
        <FavoriteColourMenu
          position={contextMenu}
          selected={contextMenu.booth.colour ?? undefined}
          config={colourConfig}
          onClose={() => setContextMenu(null)}
          onRetry={() => { setColourConfig(null); setColourAttempt(v => v + 1) }}
          onSelect={colour => { void chooseContextColour(colour) }}
        />
      )}

      <CorporateBoothDetail
        booth={selected}
        onFavoriteChange={handleFavoriteChange}
        onClose={() => setSelected(null)}
      />
    </>
  )
}
