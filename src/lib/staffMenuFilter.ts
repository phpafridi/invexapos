// The staff permission tree for one kind of business (pure — no database). staffPermissions.ts decides the profile.
import { navigationMenus, type NavItem } from '@/components/employee/constants/navigationMenus'

export type StaffProfile = {
  restaurant: boolean; bakery: boolean; food: boolean; bakeOnly: boolean
  tailor: boolean; instalments: boolean; warehouse: boolean; multi: boolean; serials: boolean
}

const KITCHEN_SHOP_PATHS = new Set([
  '/dashboard/order-process/manage-invoice', 'action:view-invoice', '/dashboard/order-process/returns', 'action:view-return',
])
const MULTI_PATHS = new Set(['/dashboard/settings/shops', '/dashboard/reports/all-shops', '/dashboard/reports/stock-comparison', '/dashboard/settings/sync-settings'])

/** The permission tree filtered for this account. */
export function menusFor(p: StaffProfile): NavItem[] {
  const kitchenOnly = p.food || p.bakeOnly
  const keep = (group: string, path: string): boolean => {
    if (MULTI_PATHS.has(path)) return p.multi
    if (path === '/dashboard/settings/warehouses') return p.warehouse
    if (path === '/dashboard/order-process/warranty') return p.serials && !kitchenOnly
    if (path === '/dashboard/settings/tailor-style-options') return p.tailor
    switch (group) {
      case 'Order Process': return p.food ? KITCHEN_SHOP_PATHS.has(path) : true // restaurants sell from Tables & Orders
      case 'Restaurant': return p.restaurant
      case 'Bakery': return p.bakery
      case 'Instalments': return p.instalments
      case 'Tailor': return p.tailor
      case 'Warehouse': return p.warehouse
      case 'Manage Purchase': return !kitchenOnly // kitchens buy in Stock → Purchases & Suppliers
      case 'Product': return kitchenOnly ? path === '/dashboard/product/damage-product' : true // kitchens: menu is in Menu
      case 'Report': return kitchenOnly ? ['/dashboard/reports/sales-report', '/dashboard/reports/sales-summery-report', '/dashboard/reports/customer-report', '/dashboard/reports/activity-log'].includes(path) : true
      case 'Settings': return kitchenOnly ? !['/dashboard/settings/measurement-units'].includes(path) : true
      default: return true
    }
  }
  const walk = (items: NavItem[], group: string): NavItem[] => items.flatMap(it => {
    if (it.children?.length) {
      const sub = walk(it.children, group)
      return sub.length ? [{ ...it, children: sub }] : []
    }
    return it.path && keep(group, it.path) ? [it] : []
  })
  return navigationMenus.flatMap(g => {
    const sub = walk(g.children || [], g.title)
    if (g.title === 'Product' && kitchenOnly && sub.length) return [{ ...g, title: 'Wastage', children: sub.map(s => ({ ...s, title: 'Wastage (spoiled / thrown away)' })) }]
    return sub.length ? [{ ...g, children: sub }] : []
  })
}

export function allowedPaths(menus: NavItem[]): Set<string> {
  const out = new Set<string>()
  const walk = (items: NavItem[]) => items.forEach(i => { if (i.path) out.add(i.path); if (i.children) walk(i.children) })
  walk(menus)
  return out
}

