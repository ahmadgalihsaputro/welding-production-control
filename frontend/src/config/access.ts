import type { Role } from '../types'
import { ALL_ROLES, findLeafByPath, navigation, type NavLeaf } from '../data/navigation'

const openPaths = new Set(['/settings/profile', '/settings/preferences', '/settings/notifications'])
const weeklyPlanAdminOnlyPaths = /^\/production\/weekly-plan\/(?:new|create|edit)(?:\/|$)/

export function rolesForPath(pathname: string): Role[] {
  if (openPaths.has(pathname)) return ALL_ROLES
  if (weeklyPlanAdminOnlyPaths.test(pathname)) return ['admin']
  const leaf = findLeafForPath(pathname)
  if (leaf) return leaf.roles
  const direct = navigation.find((group) => group.path === pathname)
  return direct?.roles ?? ALL_ROLES
}

// Detail and form routes (e.g. /production/weekly-plan/plan-1) inherit the
// roles of the closest parent menu entry, so a URL typed by hand cannot skip
// the menu guard.
function findLeafForPath(pathname: string): NavLeaf | undefined {
  const exact = findLeafByPath(pathname)
  if (exact) return exact
  let best: NavLeaf | undefined
  for (const group of navigation) {
    for (const item of group.items ?? []) {
      if (pathname.startsWith(`${item.path}/`) && (!best || item.path.length > best.path.length)) {
        best = item
      }
    }
  }
  return best
}

export function canAccess(pathname: string, role: Role): boolean {
  return rolesForPath(pathname).includes(role)
}

export function defaultPathForRole(role: Role): string {
  if (role === 'operator_assy') return '/production/assy-queue'
  if (role === 'operator_sub_assy') return '/production/queue'
  if (role === 'operator_both') return '/production/assy-queue'
  return '/'
}
