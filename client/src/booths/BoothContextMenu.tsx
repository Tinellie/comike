import { useEffect, useRef, useState } from 'react'
import type { BoothListItem } from './api'
import { saveBoothFavorite } from './api'
import { requestColours } from './colourApi'
import type { ColourPriority } from './colourApi'
import FavoriteColourMenu from '../map/booth/FavoriteColourMenu'
import { setBoothGenreIcon } from '../genres/iconApi'
import { useShinagaki } from '../social/shinagakiContext'

export default function BoothContextMenu({ booth, position, isAdmin, onChange, onClose }: {
  booth: BoothListItem
  position: { left: number; top: number }
  isAdmin: boolean
  onChange: (colour: string | null, palette: string[]) => void
  onClose: () => void
}) {
  const { refresh } = useShinagaki()
  const [config, setConfig] = useState<{ colours: ColourPriority[]; error?: string } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const busy = useRef(false)
  const active = useRef(false)

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void requestColours(controller.signal).then(colours => {
      if (!controller.signal.aborted) setConfig({ colours })
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      console.error('Booth context colours failed:', reason)
      setConfig({ colours: [], error: reason instanceof Error ? reason.message : '颜色配置加载失败' })
    })
    return () => controller.abort()
  }, [attempt])

  async function save(operation: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    setSaving(true); setError(undefined)
    try {
      await operation()
      if (active.current) onClose()
    } catch (reason) {
      console.error('Booth context action failed:', reason)
      if (active.current) setError(reason instanceof Error ? reason.message : '摊位操作保存失败')
    } finally {
      busy.current = false
      if (active.current) setSaving(false)
    }
  }

  return <FavoriteColourMenu position={{ ...position, saving, error }} selected={booth.colour ?? undefined}
    config={config} onClose={onClose} onRetry={() => { setConfig(null); setAttempt(value => value + 1) }}
    onSelect={colour => { void save(async () => {
      if (booth.colour === colour) return
      const saved = await saveBoothFavorite(booth.id, { colour })
      if (saved.colour !== colour) throw new Error('收藏颜色未保存')
      if (active.current) {
        onChange(colour, config?.colours.map(entry => entry.colour) ?? [])
        void refresh()
      }
    }) }}
    onSetGenreIcon={isAdmin ? imageIndex => { void save(() => setBoothGenreIcon(booth.id, imageIndex)) } : undefined}
    imageCount={booth.images.length} />
}
