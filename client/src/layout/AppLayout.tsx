import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Box, Button } from '@mui/material'
import { Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { useGenreSettings } from '../genres/context'
import { recordActivity } from '../activity'
import ActivityWidget from './ActivityWidget'
import MobileNavDrawer from './MobileNavDrawer'
import { visibleNavItems } from './navItems'
import TopNavBar from './TopNavBar'

const TwitterWarning = lazy(() => import('../social/TwitterWarning'))

export default function AppLayout() {
  const { user, loading, error, logout, refresh } = useAuth()
  const genres = useGenreSettings()
  const { pathname } = useLocation()
  const previous = useRef<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [loggingOut, setLoggingOut] = useState(false)

  const { main, admin } = useMemo(() => visibleNavItems(user), [user])

  useEffect(() => {
    if (loading || previous.current === pathname) return
    recordActivity(previous.current === null ? '访问网站' : '切换页面', pathname)
    previous.current = pathname
  }, [loading, pathname])

  async function signOut() {
    setLoggingOut(true)
    setLogoutError(null)
    try {
      await logout()
    } catch (reason) {
      console.error('Logout failed:', reason)
      setLogoutError(reason instanceof Error ? reason.message : '退出失败，请重试')
    } finally {
      setLoggingOut(false)
    }
  }

  return (
    <Box sx={{ minHeight: '100dvh' }}>
      <TopNavBar
        user={user}
        authLoading={loading}
        loggingOut={loggingOut}
        mainItems={main}
        adminItems={admin}
        drawerOpen={drawerOpen}
        onOpenDrawer={() => setDrawerOpen(true)}
        onSignOut={() => { void signOut() }}
      />

      <MobileNavDrawer
        open={drawerOpen}
        user={user}
        mainItems={main}
        adminItems={admin}
        loggingOut={loggingOut}
        onOpen={() => setDrawerOpen(true)}
        onClose={() => setDrawerOpen(false)}
        onSignOut={() => { void signOut() }}
      />

      {error && (
        <Alert severity="error" action={<Button onClick={() => { void refresh() }}>重试</Button>}>
          {error}
        </Alert>
      )}
      {logoutError && (
        <Alert severity="error" onClose={() => setLogoutError(null)}>
          {logoutError}
        </Alert>
      )}
      {genres.enabled && genres.error && (
        <Alert severity="warning" action={<Button onClick={genres.retry}>重试</Button>}>
          {genres.error}
        </Alert>
      )}

      <Box component="main">
        <Outlet />
      </Box>

      {user?.isAdmin && (
        <Suspense fallback={null}>
          <TwitterWarning key={user.id} />
        </Suspense>
      )}
      {user?.isAdmin && pathname !== '/dashboard' && <ActivityWidget key={user.id} />}
    </Box>
  )
}
