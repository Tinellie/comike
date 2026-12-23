import type { AuthUser } from '../auth/context'

export type NavGroup = 'primary' | 'tools' | 'admin'
export type NavIconKey = 'home' | 'map' | 'plan' | 'hub'

export interface NavItem {
  to: string
  label: string
  access: 'public' | 'user' | 'admin'
  group: NavGroup
  icon?: NavIconKey
  end?: boolean
}

export const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', label: 'Home', access: 'public', group: 'primary', icon: 'home', end: true },
  { to: '/map', label: 'Map', access: 'public', group: 'primary', icon: 'map', end: true },
  { to: '/plan', label: 'Plan', access: 'user', group: 'primary', icon: 'plan', end: false },
  { to: '/hub', label: 'Hub', access: 'user', group: 'primary', icon: 'hub', end: true },
  { to: '/import', label: 'Import', access: 'user', group: 'tools', end: true },
  { to: '/dashboard', label: 'Dashboard', access: 'admin', group: 'admin', end: true },
  { to: '/crawler', label: 'Crawler', access: 'admin', group: 'admin', end: true },
  { to: '/preview', label: 'Preview', access: 'admin', group: 'admin', end: true },
  { to: '/corporate-preview', label: '企业馆预览', access: 'admin', group: 'admin', end: true },
]

export function visibleNavItems(user: AuthUser | null): {
  primary: NavItem[]
  tools: NavItem[]
  admin: NavItem[]
} {
  const allowed = NAV_ITEMS.filter(item => {
    if (item.access === 'public') return true
    if (item.access === 'user') return Boolean(user)
    return Boolean(user?.isAdmin)
  })
  return {
    primary: allowed.filter(item => item.group === 'primary'),
    tools: allowed.filter(item => item.group === 'tools'),
    admin: allowed.filter(item => item.group === 'admin'),
  }
}

export function isNavItemActive(item: NavItem, pathname: string): boolean {
  if (item.end) return pathname === item.to
  return pathname === item.to || pathname.startsWith(`${item.to}/`)
}
