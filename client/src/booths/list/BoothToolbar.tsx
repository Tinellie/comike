import type { ReactNode } from 'react'
import { Box, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material'
import ColourPreferences from '../ColourPreferences'
import PixivMenu from '../../social/PixivMenu'
import ShinagakiBatchButton from '../../social/ShinagakiBatchButton'

export function BoothHeader({ children }: { children?: ReactNode }) {
  return <Stack direction="row" sx={{ mb: 2, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 2 }}>
    <Box>
      <Typography variant="h4" sx={{ fontWeight: 700 }}>Booth List</Typography>
      <Typography variant="body2" color="text.secondary">Comiket 社团列表</Typography>
    </Box>
    <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
      {children}
    </Stack>
  </Stack>
}

export interface BoothToolbarProps {
  userId: string | undefined
  favoritesOnly: boolean
  onFavoritesOnlyChange: (checked: boolean) => void
  onColoursSaved: (ordered: string[]) => void
  eventControl: ReactNode
  search: string
  onSearchChange: (value: string) => void
}

export default function BoothToolbar({
  userId, favoritesOnly, onFavoritesOnlyChange, onColoursSaved, eventControl, search, onSearchChange,
}: BoothToolbarProps) {
  const isLoggedIn = Boolean(userId)
  return <BoothHeader>
    {isLoggedIn && <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
      <FormControlLabel
        label="仅收藏"
        control={<Switch size="small" checked={favoritesOnly} onChange={(_event, checked) => onFavoritesOnlyChange(checked)} />}
      />
      <ColourPreferences onSaved={onColoursSaved} />
    </Stack>}
    {eventControl}
    <TextField
      type="search"
      size="small"
      label="搜索"
      placeholder={isLoggedIn
        ? '社团名、作者名、Twitter/Pixiv ID、genre、tags、memo'
        : '社团名、作者名、Twitter/Pixiv ID、genre、tags'}
      value={search}
      slotProps={{ htmlInput: { maxLength: 255 } }}
      sx={{ width: 320, maxWidth: '100%' }}
      onChange={event => onSearchChange(event.target.value)}
    />
    {userId && <>
      <ShinagakiBatchButton key={userId} />
      <PixivMenu />
    </>}
  </BoothHeader>
}
