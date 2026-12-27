import type { ReactNode } from 'react'
import { FormControlLabel, Stack, Switch, TextField } from '@mui/material'
import ColourPreferences from '../ColourPreferences'
import AdminBatchMenu from './AdminBatchMenu'

export interface BoothSearchBarProps {
  userId: string | undefined
  isAdmin: boolean
  favoritesOnly: boolean
  onFavoritesOnlyChange: (checked: boolean) => void
  onColoursSaved?: (ordered: string[]) => void
  eventControl: ReactNode
  modeControl?: ReactNode
  search: string
  onSearchChange: (value: string) => void
  searchPlaceholder?: string
  showSearch?: boolean
}

export default function BoothSearchBar({
  userId,
  isAdmin,
  favoritesOnly,
  onFavoritesOnlyChange,
  onColoursSaved,
  eventControl,
  modeControl,
  search,
  onSearchChange,
  searchPlaceholder,
  showSearch = true,
}: BoothSearchBarProps) {
  const isLoggedIn = Boolean(userId)

  return (
    <Stack
      direction={{ xs: 'column', md: 'row' }}
      spacing={1}
      sx={{ mb: 1.25, alignItems: { xs: 'stretch', md: 'center' } }}
    >
      {showSearch && (
        <TextField
          type="search"
          size="small"
          placeholder={searchPlaceholder ?? (isLoggedIn ? '搜索社团、作者、ID、标签、Memo' : '搜索社团、作者、ID、标签')}
          value={search}
          slotProps={{ htmlInput: { maxLength: 255, 'aria-label': '搜索社团' } }}
          sx={{
            flex: { md: '1 1 300px' },
            maxWidth: { md: 440 },
            '& .MuiInputBase-input': { fontSize: '0.875rem' },
          }}
          onChange={event => onSearchChange(event.target.value)}
        />
      )}

      <Stack
        direction="row"
        sx={{
          alignItems: 'center',
          gap: 1,
          flexWrap: 'wrap',
          ml: { md: 'auto' },
        }}
      >
        {eventControl}
        {isLoggedIn && (
          <>
            <FormControlLabel
              sx={{ m: 0 }}
              label="仅收藏"
              control={
                <Switch
                  size="small"
                  checked={favoritesOnly}
                  onChange={(_event, checked) => onFavoritesOnlyChange(checked)}
                />
              }
            />
            <ColourPreferences onSaved={onColoursSaved} />
          </>
        )}
        {isAdmin && userId && <AdminBatchMenu key={userId} />}
        {modeControl}
      </Stack>
    </Stack>
  )
}
