import { useEffect, useRef, useState } from 'react'
import { Alert, Button, CircularProgress, Drawer, Popover, Stack, TextField, Typography, useMediaQuery, useTheme } from '@mui/material'
import type { BoothListItem } from './api'
import { saveBoothFavorite } from './api'
import type { BoothLinkField } from './BoothMedia'
import { realCircleId } from './circleId'
import { useShinagaki } from '../social/shinagakiContext'
import AdminLinkEditor from './editor/AdminLinkEditor'
import ColourSelector from './editor/ColourSelector'

type Patch = Partial<Pick<BoothListItem, 'colour' | 'memo' | BoothLinkField>>
type Edit = { kind: 'favorite'; patch: { colour?: string | null; memo?: string } }
  | { kind: 'link'; field: BoothLinkField; value: string | null }

export default function BoothEditor({ booth, anchor, isAdmin, onChange, onClose }: {
  booth: BoothListItem
  anchor: HTMLElement
  isAdmin: boolean
  onChange: (patch: Patch, colours: string[]) => void
  onClose: () => void
}) {
  const { refresh: refreshShinagaki } = useShinagaki()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
  const [colours, setColours] = useState<string[]>([])
  const [paletteLoading, setPaletteLoading] = useState(true)
  const [paletteAttempt, setPaletteAttempt] = useState(0)
  const [paletteError, setPaletteError] = useState<string | null>(null)
  const [colour, setColour] = useState(booth.colour)
  const [memo, setMemo] = useState(booth.memo ?? '')
  const [links, setLinks] = useState(booth)
  const [pending, setPending] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const applied = useRef<Patch>({
    colour: booth.colour, memo: booth.memo ?? '',
    circle_id: realCircleId(booth.circle_id), pixiv_id: booth.pixiv_id, twitter_id: booth.twitter_id,
  })
  const queue = useRef<Promise<boolean>>(Promise.resolve(true))
  const failures = useRef(new Map<string, { edit: Edit; message: string }>())

  useEffect(() => {
    const controller = new AbortController()
    void fetch('/api/colours', { cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) })
      .then(async response => {
        const body: { colours: { colour: string }[]; message?: string } = await response.json()
        if (!response.ok) throw new Error(body.message ?? '颜色加载失败')
        setColours(body.colours.map(entry => entry.colour))
        setPaletteError(null)
      }).catch((reason: unknown) => {
        if (controller.signal.aborted) return
        console.error('Editor colours failed:', reason)
        setPaletteError(reason instanceof Error ? reason.message : '颜色加载失败')
      }).finally(() => { if (!controller.signal.aborted) setPaletteLoading(false) })
    return () => controller.abort()
  }, [paletteAttempt])

  function save(edit: Edit, retry = false): Promise<boolean> {
    const key = edit.kind === 'link' ? edit.field : edit.patch.memo !== undefined ? 'memo' : 'colour'
    const value = edit.kind === 'link' ? edit.value : edit.patch.memo !== undefined ? edit.patch.memo : edit.patch.colour
    if (!retry && applied.current[key] === value) return queue.current
    const patch: Patch = edit.kind === 'link' ? { [edit.field]: edit.value } : edit.patch
    applied.current = { ...applied.current, ...patch }
    if (edit.kind === 'favorite' && edit.patch.colour !== undefined) setColour(edit.patch.colour)
    if (edit.kind === 'link') setLinks(previous => ({ ...previous, ...patch }))
    onChange(patch, colours)
    setPending(count => count + 1)
    setSaved(false)
    const operation = async () => {
      try {
        if (edit.kind === 'favorite') await saveBoothFavorite(booth.id, edit.patch)
        else {
          const response = await fetch(`/api/booths/${booth.id}/link`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ field: edit.field, value: edit.value }),
            signal: AbortSignal.timeout(20_000),
          })
          const result: { circle_id?: string | null; message?: string } = await response.json()
          if (!response.ok) throw new Error(result.message ?? `保存失败（HTTP ${response.status}）`)
          if (edit.field === 'circle_id' && result.circle_id !== undefined) {
            const nextPatch: Patch = { circle_id: result.circle_id }
            setLinks(previous => ({ ...previous, ...nextPatch }))
            onChange(nextPatch, colours)
          }
        }
        if ((edit.kind === 'favorite' && edit.patch.colour !== undefined) || (edit.kind === 'link' && edit.field === 'twitter_id')) {
          void refreshShinagaki()
        }
        failures.current.delete(key)
        setError([...failures.current.values()].map(failure => failure.message).join('；') || null)
        setSaved(failures.current.size === 0)
        return true
      } catch (reason) {
        console.error('Booth edit failed:', reason)
        failures.current.set(key, { edit, message: reason instanceof Error ? reason.message : '保存失败' })
        setError([...failures.current.values()].map(failure => failure.message).join('；'))
        return false
      } finally { setPending(count => count - 1) }
    }
    const next = queue.current.then(operation)
    queue.current = next
    return next
  }

  function saveMemo() {
    return save({ kind: 'favorite', patch: { memo } })
  }

  async function close() {
    if (await saveMemo() && !failures.current.size) onClose()
  }

  const content = (
    <Stack role="dialog" aria-label={`${booth.circle_name} 操作面板`} spacing={1.5}
      sx={{
        p: 2,
        pb: isMobile ? 'calc(16px + env(safe-area-inset-bottom))' : 2,
        width: isMobile ? '100%' : 420,
        maxWidth: isMobile ? '100%' : 'calc(100vw - 32px)',
        boxSizing: 'border-box',
      }}>
      <Typography variant="subtitle2">{booth.circle_name}</Typography>

      <ColourSelector
        colour={colour}
        colours={colours}
        loading={paletteLoading}
        error={paletteError}
        disabled={pending > 0}
        onSelect={nextColour => { void save({ kind: 'favorite', patch: { colour: nextColour } }) }}
        onClear={() => { void save({ kind: 'favorite', patch: { colour: null } }) }}
        onRetryPalette={() => { setPaletteLoading(true); setPaletteAttempt(value => value + 1) }}
      />

      <TextField
        label="Memo"
        multiline
        minRows={isMobile ? 3 : 4}
        maxRows={10}
        value={memo}
        onChange={event => { setMemo(event.target.value); setSaved(false) }}
        onBlur={() => { void saveMemo() }}
      />

      {isAdmin && <AdminLinkEditor
        booth={links}
        disabled={pending > 0}
        onSaveLink={(field, value) => { void save({ kind: 'link', field, value }) }}
      />}

      {error && <Alert severity="error" action={<Button disabled={pending > 0} onClick={() => {
        for (const failure of [...failures.current.values()]) void save(failure.edit, true)
      }}>重试</Button>}>{error}</Alert>}

      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', minHeight: 32 }}>
        {pending > 0
          ? <CircularProgress size={18} aria-label="正在保存" />
          : <Typography variant="caption" color="text.secondary">{saved ? '已保存' : '颜色即时保存，Memo 失焦保存'}</Typography>}
        <Button size="small" variant={isMobile ? 'contained' : 'text'} disabled={pending > 0} onMouseDown={event => event.preventDefault()} onClick={() => { void close() }}>
          完成
        </Button>
      </Stack>
    </Stack>
  )

  if (isMobile) {
    return (
      <Drawer
        anchor="bottom"
        open
        onClose={() => { void close() }}
        slotProps={{ paper: { sx: { borderRadius: '16px 16px 0 0' } } }}
      >
        {content}
      </Drawer>
    )
  }

  return (
    <Popover open anchorEl={anchor} onClose={() => { void close() }}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
      {content}
    </Popover>
  )
}
