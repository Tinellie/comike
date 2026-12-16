import { useState } from 'react'
import { Badge, Box, IconButton, Tooltip } from '@mui/material'
import type { BoothSummary } from './api'
import { realCircleId } from './circleId'
import { useShinagaki } from '../social/shinagakiContext'

function BoothImage({ url, name, large, compact }: { url: string; name: string; large: boolean; compact: boolean }) {
  const [failed, setFailed] = useState(false)
  const height = compact ? 64 : 112
  return failed ? <Box sx={{ width: large ? 200 : '50%', p: large ? 2 : 0.5, maxHeight: large ? undefined : height, overflowY: 'auto', color: 'error.main', fontSize: 12, overflowWrap: 'anywhere' }}>
    图片加载失败：{name}
  </Box> : <Box component="img" src={url} alt={name} loading="lazy" decoding="async"
    onError={() => setFailed(true)}
    sx={{ width: 'auto', maxWidth: large ? 'min(200px, calc(50% - 4px))' : '50%', height: large ? 'auto' : height, maxHeight: large ? 200 : undefined, objectFit: 'contain', display: 'block' }} />
}

export function BoothImages({ booth, large = false, compact = false }: { booth: BoothSummary; large?: boolean; compact?: boolean }) {
  return <Box sx={{ width: '100%', minHeight: large ? 76 : compact ? 64 : 112, display: 'flex', flexWrap: 'wrap', gap: large ? 1 : 0, alignItems: 'center', justifyContent: 'center' }}>
    {booth.imageUrls.length
      ? booth.imageUrls.map((url, index) => <BoothImage key={url} url={url} name={`${booth.circle_name} 图片 ${index + 1}`} large={large} compact={compact} />)
      : <Box sx={{ color: 'text.disabled', fontSize: 12 }}>暂无图片</Box>}
  </Box>
}

export type BoothLinkField = 'circle_id' | 'pixiv_id' | 'twitter_id'
export type BoothLinkProvider = 'circlems' | 'pixiv' | 'twitter'

export function BoothLinks({ booth, onEdit, only, size = 36 }: {
  booth: BoothSummary
  onEdit?: (field: BoothLinkField) => void
  only?: readonly BoothLinkProvider[]
  size?: number
}) {
  const { indicators } = useShinagaki()
  const circleId = realCircleId(booth.circle_id)
  const allLinks = [
    { key: 'circlems' as const, field: 'circle_id' as const, label: 'Circle.ms', href: circleId ? `https://portal.circle.ms/Circle/Index/${encodeURIComponent(circleId)}` : null },
    { key: 'pixiv' as const, field: 'pixiv_id' as const, label: 'Pixiv', href: booth.pixiv_id ? `https://www.pixiv.net/users/${encodeURIComponent(booth.pixiv_id)}` : null },
    { key: 'twitter' as const, field: 'twitter_id' as const, label: 'Twitter / X', href: booth.twitter_id ? `https://x.com/${encodeURIComponent(booth.twitter_id)}/media?filter=photo` : null },
  ]
  const links = only ? allLinks.filter(link => only.includes(link.key)) : allLinks
  return <Box sx={{ display: 'flex', gap: 0.75 }} onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    {links.map(link => {
      const indicator = link.key === 'twitter' && link.href && !onEdit ? indicators[booth.id] : undefined
      const indicatorTitle = indicator?.status === 'latest' ? '最新品书'
        : indicator?.status === 'latest_release' ? '最新新刊/新品'
          : indicator?.status === 'history' ? '历史品书' : ''
      const indicatorColor = indicator?.status === 'latest' ? 'error'
        : indicator?.status === 'latest_release' ? 'warning' : 'primary'
      const label = indicator ? `${link.label}（${indicatorTitle} · ${indicator.count} 个活动）` : link.label
      const icon = <Box component="img" src={`/icons/${link.key}.png`} alt="" sx={{ width: '100%', height: '100%', display: 'block', objectFit: 'cover', ...(link.href || onEdit ? {} : { filter: 'grayscale(1)', opacity: 0.25 }) }} />
      const sx = { width: size, height: size, p: 0, flexShrink: 0, borderRadius: 2, overflow: 'hidden', bgcolor: 'action.hover' }
      return <Tooltip key={link.key} title={onEdit ? `编辑 ${link.label} ID` : link.href ? label : `${link.label}：未提供`}>
        <Badge badgeContent={indicator?.count} max={99} overlap="circular" color={indicatorColor} invisible={!indicator}
          sx={{ '& .MuiBadge-badge': { minWidth: 18, height: 18, px: 0.5, fontSize: '0.7rem', fontWeight: 700, borderRadius: 9, boxShadow: '0 0 0 2px white' } }}>
        {onEdit ? <IconButton aria-label={`编辑 ${link.label} ID`} onClick={() => onEdit(link.field)} sx={sx}>{icon}</IconButton> : link.href
          ? <IconButton component="a" href={link.href} target="_blank" rel="noopener noreferrer" aria-label={label} sx={sx}>{icon}</IconButton>
          : <Box component="span" sx={{ display: 'inline-flex' }}><IconButton disabled aria-label={`${link.label}（未提供）`} sx={sx}>{icon}</IconButton></Box>}
        </Badge>
      </Tooltip>
    })}
  </Box>
}
