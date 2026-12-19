import { BottomNavigation, BottomNavigationAction, Paper, SvgIcon } from '@mui/material'
import { NavLink, useLocation } from 'react-router-dom'
import { isNavItemActive } from './navItems'
import type { NavIconKey, NavItem } from './navItems'

function NavGlyph({ kind }: { kind?: NavIconKey }) {
  if (kind === 'map') {
    return (
      <SvgIcon fontSize="small" viewBox="0 0 24 24">
        <path d="m20.5 3-.16.03L15 5.1 9 3 3.36 4.9c-.21.07-.36.25-.36.48V20.5c0 .28.22.5.5.5l.16-.03L9 18.9l6 2.1 5.64-1.9c.21-.07.36-.25.36-.48V3.5c0-.28-.22-.5-.5-.5M15 19l-6-2.11V5l6 2.11z" />
      </SvgIcon>
    )
  }
  if (kind === 'plan') {
    return (
      <SvgIcon fontSize="small" viewBox="0 0 24 24">
        <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2m-9 14-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8z" />
      </SvgIcon>
    )
  }
  if (kind === 'hub') {
    return (
      <SvgIcon fontSize="small" viewBox="0 0 24 24">
        <path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92" />
      </SvgIcon>
    )
  }
  return (
    <SvgIcon fontSize="small" viewBox="0 0 24 24">
      <path d="M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z" />
    </SvgIcon>
  )
}

export interface MobileBottomNavProps {
  items: readonly NavItem[]
  hidden?: boolean
}

export default function MobileBottomNav({ items, hidden = false }: MobileBottomNavProps) {
  const { pathname } = useLocation()
  const activeItem = items.find(item => isNavItemActive(item, pathname))

  return (
    <Paper
      component="nav"
      aria-label="底部主导航"
      elevation={3}
      square
      sx={{
        display: { xs: 'block', md: 'none' },
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: theme => theme.zIndex.appBar,
        borderTop: 1,
        borderColor: 'divider',
        pb: 'env(safe-area-inset-bottom)',
        transform: hidden ? 'translateY(100%)' : 'translateY(0)',
        transition: 'transform 220ms cubic-bezier(0.4, 0, 0.2, 1)',
        pointerEvents: hidden ? 'none' : 'auto',
      }}
    >
      <BottomNavigation
        showLabels
        value={activeItem?.to ?? false}
        sx={{ height: 56 }}
      >
        {items.map(item => (
          <BottomNavigationAction
            key={item.to}
            value={item.to}
            label={item.label}
            component={NavLink}
            to={item.to}
            end={item.end}
            icon={<NavGlyph kind={item.icon} />}
            sx={{
              minWidth: 0,
              py: 0.75,
              '& .MuiBottomNavigationAction-label': {
                fontSize: '0.72rem',
                mt: 0.25,
                '&.Mui-selected': { fontSize: '0.72rem', fontWeight: 700 },
              },
              '& .MuiSvgIcon-root': {
                px: 1.5,
                py: 0.25,
                boxSizing: 'content-box',
                borderRadius: 99,
                transition: 'background-color 150ms ease',
              },
              '&.Mui-selected .MuiSvgIcon-root': {
                bgcolor: 'action.selected',
              },
            }}
          />
        ))}
      </BottomNavigation>
    </Paper>
  )
}
