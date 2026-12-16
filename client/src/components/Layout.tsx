import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Alert, AppBar, Box, Button, Divider, Fab, Paper, Toolbar, Typography } from '@mui/material'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/context'
import GenreMenu from '../genres/GenreMenu'
import { useGenreSettings } from '../genres/context'
import { recordActivity } from '../activity'
const Activity = lazy(() => import('../pages/Activity'))
const TwitterWarning = lazy(() => import('../social/TwitterWarning'))

function ActivityWidget() {
  const [open, setOpen] = useState(false)
  return <Box sx={{ position: 'fixed', right: 16, bottom: 16, zIndex: theme => theme.zIndex.drawer + 1 }}>
    {open && <Paper elevation={6} id="activity-log-panel" sx={{
      position: 'absolute', right: 0, bottom: 72, width: 'min(720px, calc(100vw - 32px))',
      maxHeight: 'calc(100dvh - 104px)', overflow: 'auto',
    }}>
      <Suspense fallback={null}><Activity /></Suspense>
    </Paper>}
    <Fab variant="extended" color="primary" aria-label={open ? '收回日志' : '展开日志'}
      aria-expanded={open} aria-controls={open ? 'activity-log-panel' : undefined}
      onClick={() => setOpen(value => !value)}>Log</Fab>
  </Box>
}

export default function Layout() {
  const { user, loading, error, logout, refresh } = useAuth()
  const genres = useGenreSettings()
  const { pathname } = useLocation()
  const previous = useRef<string | null>(null)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [loggingOut, setLoggingOut] = useState(false)
  useEffect(() => {
    if (loading || previous.current === pathname) return
    recordActivity(previous.current === null ? '访问网站' : '切换页面', pathname)
    previous.current = pathname
  }, [loading, pathname])
  async function signOut() {
    setLoggingOut(true); setLogoutError(null)
    try { await logout() } catch (error) {
      console.error('Logout failed:', error)
      setLogoutError(error instanceof Error ? error.message : '退出失败，请重试')
    } finally { setLoggingOut(false) }
  }
  return (
    <Box sx={{ minHeight: '100dvh' }}>
      <AppBar position="static" elevation={0} component="header">
        <Toolbar sx={{ gap: { xs: 1, sm: 3 } }}>
          <Typography variant="h6" component="span" sx={{ flexShrink: 0 }}>
            Comike
          </Typography>
          <Box component="nav" aria-label="Main navigation" sx={{ display: 'flex', gap: 1, minWidth: 0, overflowX: 'auto' }}>
            {[
              { to: '/', label: 'Home' },
              { to: '/map', label: 'Map' },
              ...(user ? [{ to: '/plan', label: 'Plan' }, { to: '/import', label: 'Import' }] : []),
            ].map(({ to, label }) => (
              <Button
                key={to}
                component={NavLink}
                to={to}
                end
                color="inherit"
                sx={{
                  flexShrink: 0,
                  '&.active': { backgroundColor: 'rgba(255, 255, 255, 0.18)' },
                }}
              >
                {label}
              </Button>
            ))}
            {user?.isAdmin && <>
              <Divider orientation="vertical" flexItem sx={{ borderColor: 'rgba(255,255,255,0.5)', mx: 0.5 }} />
              {[
                { to: '/preview', label: 'Preview' },
                { to: '/crawler', label: 'Crawler' },
                { to: '/dashboard', label: 'Dashboard' },
              ].map(({ to, label }) => <Button key={to} component={NavLink} to={to} end color="inherit"
                sx={{ flexShrink: 0, '&.active': { backgroundColor: 'rgba(255, 255, 255, 0.18)' } }}>
                {label}
              </Button>)}
            </>}
          </Box>
          {user ? <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
            <Typography variant="body2">{user.username}{user.isAdmin ? '（管理员）' : ''}</Typography>
            <Button color="inherit" disabled={loggingOut}
              onClick={() => { void signOut() }}>Logout</Button>
          </Box> : <Button component={NavLink} to="/login" color="inherit" disabled={loading}
            sx={{ ml: 'auto', flexShrink: 0, '&.active': { backgroundColor: 'rgba(255, 255, 255, 0.18)' } }}>
            Login
          </Button>}
          <GenreMenu />
        </Toolbar>
      </AppBar>
      {error && <Alert severity="error" action={<Button onClick={() => { void refresh() }}>重试</Button>}>{error}</Alert>}
      {logoutError && <Alert severity="error" onClose={() => setLogoutError(null)}>{logoutError}</Alert>}
      {genres.enabled && genres.error && <Alert severity="warning"
        action={<Button onClick={genres.retry}>重试</Button>}>{genres.error}</Alert>}
      <Box component="main">
        <Outlet />
      </Box>
      {user?.isAdmin && <Suspense fallback={null}><TwitterWarning key={user.id} /></Suspense>}
      {user?.isAdmin && pathname !== '/dashboard' && <ActivityWidget key={user.id} />}
    </Box>
  )
}
