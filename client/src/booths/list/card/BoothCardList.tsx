import { Stack, Typography } from '@mui/material'
import type { BoothListItem } from '../../api'
import BoothCard from './BoothCard'

export interface BoothCardListProps {
  items: BoothListItem[]
  loading: boolean
  error: string | null
  isLoggedIn: boolean
  genreText: (genre: string) => string
  onSelectBooth: (booth: BoothListItem) => void
  onOpenEditor: (booth: BoothListItem, anchor: HTMLElement) => void
}

export default function BoothCardList({
  items,
  loading,
  error,
  isLoggedIn,
  genreText,
  onSelectBooth,
  onOpenEditor,
}: BoothCardListProps) {
  if (!loading && !error && !items.length) {
    return (
      <Typography sx={{ p: 4, textAlign: 'center', color: 'text.secondary' }}>
        没有符合条件的社团
      </Typography>
    )
  }

  return (
    <Stack spacing={0} sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
      {items.map(booth => (
        <BoothCard
          key={booth.id}
          booth={booth}
          isLoggedIn={isLoggedIn}
          genreText={genreText}
          onSelect={onSelectBooth}
          onOpenEditor={onOpenEditor}
        />
      ))}
    </Stack>
  )
}
