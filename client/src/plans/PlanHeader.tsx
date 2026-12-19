import { Box, Button, ButtonBase, MenuItem, Stack, SvgIcon, TextField, Typography } from '@mui/material'
import type { BoothEventOption } from '../booths/api'

function ShareIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z" />
    </SvgIcon>
  )
}

function CheckIcon() {
  return (
    <SvgIcon sx={{ fontSize: 16 }} viewBox="0 0 24 24">
      <path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
    </SvgIcon>
  )
}

export interface PlanHeaderProps {
  title: string
  isShareMode: boolean
  isUserMode: boolean
  isLoggedIn: boolean
  events: readonly BoothEventOption[]
  days: readonly { weekday: string; label: string }[]
  eventId: string
  weekday: string
  hasPlan: boolean
  syncing: boolean
  copied: boolean
  onEventChange: (eventId: string) => void
  onWeekdayChange: (weekday: string) => void
  onSync: () => void
  onShare: () => void
}

export default function PlanHeader({
  title,
  isShareMode,
  isUserMode,
  isLoggedIn,
  events,
  days,
  eventId,
  weekday,
  hasPlan,
  syncing,
  copied,
  onEventChange,
  onWeekdayChange,
  onSync,
  onShare,
}: PlanHeaderProps) {
  const canSync = !isShareMode && !isUserMode && isLoggedIn && Boolean(eventId)
  const dayOptions = days.length > 1 ? [{ weekday: '', label: '全部' }, ...days] : []

  return (
    <Stack
      direction="row"
      sx={{
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 1.25,
        mb: 1.5,
      }}
    >
      <Typography variant="h6" component="h1" sx={{ fontWeight: 700, mr: 0.5 }}>
        {title}
      </Typography>

      {!isShareMode && events.length > 0 && (
        <TextField
          select
          size="small"
          aria-label="活动"
          value={eventId}
          onChange={event => onEventChange(event.target.value)}
          sx={{ minWidth: 100, '& .MuiInputBase-input': { py: 0.75, fontSize: '0.875rem' } }}
        >
          {events.map(ev => (
            <MenuItem key={ev.eventId} value={ev.eventId}>
              {ev.shortName ?? ev.code ?? `C${ev.comiket}`}
            </MenuItem>
          ))}
        </TextField>
      )}

      {dayOptions.length > 0 && (
        <Box
          role="group"
          aria-label="选择日期"
          sx={{
            display: 'inline-flex',
            p: 0.375,
            gap: 0.375,
            borderRadius: 2,
            bgcolor: 'action.hover',
          }}
        >
          {dayOptions.map(day => {
            const active = day.weekday === weekday
            return (
              <ButtonBase
                key={day.weekday}
                aria-pressed={active}
                onClick={() => onWeekdayChange(day.weekday)}
                sx={{
                  px: 1.25,
                  height: 30,
                  borderRadius: 1.5,
                  fontSize: '0.8125rem',
                  fontWeight: active ? 700 : 500,
                  color: active ? 'primary.main' : 'text.secondary',
                  bgcolor: active ? 'background.paper' : 'transparent',
                  boxShadow: active ? 1 : 'none',
                  transition: 'background-color 140ms ease, color 140ms ease',
                  whiteSpace: 'nowrap',
                }}
              >
                {day.label}
              </ButtonBase>
            )
          })}
        </Box>
      )}

      {(canSync || hasPlan) && (
        <Stack direction="row" spacing={1} sx={{ ml: { xs: 0, sm: 'auto' }, alignItems: 'center' }}>
          {canSync && (
            <Button
              size="small"
              variant="outlined"
              disabled={syncing}
              onClick={onSync}
              sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
            >
              {syncing ? '同步中…' : hasPlan ? '从路线更新' : '从路线生成'}
            </Button>
          )}
          {hasPlan && (
            <Button
              size="small"
              color={copied ? 'success' : 'inherit'}
              startIcon={copied ? <CheckIcon /> : <ShareIcon />}
              onClick={onShare}
              sx={{
                textTransform: 'none',
                whiteSpace: 'nowrap',
                bgcolor: 'action.hover',
                '&:hover': { bgcolor: 'action.selected' },
              }}
            >
              {copied ? '已复制' : '分享链接'}
            </Button>
          )}
        </Stack>
      )}
    </Stack>
  )
}
