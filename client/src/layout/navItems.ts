import type { AuthUser } from '../auth/context'

export interface NavItem {
  to: string
  label: string
  access: 'public' | 'user' | 'admin'
  group: 'main' | 'admin'
  end?: boolean
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Home', access: 'public', group: 'main', end: true },
  { to: '/map', label: 'Map', access: 'public', group: 'main', end: true },
  { to: '/plan', label: 'Plan', access: 'user', group: 'main', end: false },
  { to: '/import', label: 'Import', access: 'user', group: 'main', end: true },
  { to: '/preview', label: 'Preview', access: 'admin', group: 'admin', end: true },
  { to: '/crawler', label: 'Crawler', access: 'admin', group: 'admin', end: true },
  { to: '/dashboard', label: 'Dashboard', access: 'admin', group: 'admin', end: true },
]

export function visibleNavItems(user: AuthUser | null): { main: NavItem[]; admin: NavItem[] } {
  const allowed = NAV_ITEMS.filter(item => {
    if (item.access === 'public') return true
    if (item.access === 'user') return Boolean(user)
    return Boolean(user?.isAdmin)
  })
  return {
    main: allowed.filter(item => item.group === 'main'),
    admin: allowed.filter(item => item.group === 'admin'),
  }
}

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.end) return pathname === item.to
  return pathname === item.to || pathname.startsWith(`${item.to}/`)
}

export function pageTitleFor(pathname: string): string | null {
  if (pathname === '/login') return 'Login'
  const matched = NAV_ITEMS.find(item => isNavItemActive(item, pathname))
  return matched?.label ?? null
}
