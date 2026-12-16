'use client'
import Link from 'next/link';
import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useLook } from '@/lib/appearance';

// Native React expand/collapse for the sidebar's dropdown sections. The
// previous approach relied on a legacy jQuery script (app.js's
// $.AdminLTE.tree()) that binds click handlers ONCE, directly, to
// whatever menu items exist in the DOM at that exact moment — not
// delegated. Since this menu is built from useSession() data that loads
// asynchronously, sections could render after that one-time binding ran
// and would then have no click handler at all. Driving open/closed state
// from React removes that category of bug entirely.
//
// `prefix` lets a section auto-open (and show as active) when the current
// route is one of its children, so refreshing on a sub-page — or just
// navigating there — doesn't collapse the menu you're actually in.
function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <li style={{ padding: '14px 15px 4px', pointerEvents: 'none' }}>
      <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, color: '#6b7a99', textTransform: 'uppercase' }}>
        {children}
      </span>
    </li>
  );
}

function Section({
  title,
  icon,
  prefix,
  children,
}: {
  title: string
  icon: React.ReactNode
  prefix?: string | string[]
  children: React.ReactNode
}) {
  const pathname = usePathname();
  const prefixes = Array.isArray(prefix) ? prefix : prefix ? [prefix] : [];
  const isChildActive = Boolean(pathname && prefixes.some((p) => pathname.startsWith(p)));
  const [open, setOpen] = useState(isChildActive);

  useEffect(() => {
    if (isChildActive) setOpen(true);
  }, [isChildActive]);

  return (
    <li className={open ? 'treeview active' : 'treeview'}>
      <a href="#" onClick={(e) => { e.preventDefault(); setOpen(!open); }}>
        {icon}<span>{title}</span><i className="fa fa-angle-left pull-right"></i>
      </a>
      <ul className="treeview-menu" style={{ display: open ? 'block' : 'none' }}>
        {children}
      </ul>
    </li>
  );
}

// A single sidebar link, highlighted with the "active" class whenever
// it's the current page — this is what was completely missing before.
function NavLink({
  href,
  icon,
  label,
}: {
  href: string
  icon: React.ReactNode
  label: React.ReactNode
}) {
  const pathname = usePathname();
  const isActive = pathname === href;
  return (
    <li className={isActive ? 'active' : undefined}>
      <Link href={href}>{icon}<span>{label}</span></Link>
    </li>
  );
}

export default function Navigation({ variant = 'sidebar' }: { variant?: 'sidebar' | 'dock' } = {}) {
  const { data: session } = useSession();
  const roles = (session?.user?.roles as string[]) || [];
  const isSuperAdmin = Boolean((session?.user as any)?.is_super_admin);
  const isWarehouseShop = Boolean((session?.user as any)?.is_warehouse);
  const isShopAdmin = (session?.user as any)?.flag === '1';
  const pathname = usePathname();

  // A shop admin (owner/manager account, flag='1') ALWAYS has full,
  // unconditional access to their own shop's operations — this does not
  // depend on their roles array being empty. Granular checkboxes are for
  // limiting individual STAFF accounts (flag='0'); an admin account
  // should never end up accidentally restricted because someone forgot
  // to check a box or click "Grant Full Access".
  const showAll = isShopAdmin; // a staff account with no ticked permissions sees nothing, not everything

  // Head Office is reports-and-oversight ONLY now — no product catalog
  // management, no purchasing, no direct warehouse operations. Every
  // warehouse-flagged shop operates independently through its own login
  // (adding products, making purchases, sending transfers); Head Office
  // watches deep reports across every franchise AND every warehouse
  // instead of doing any of that work itself.
  const HEAD_OFFICE_MENUS = new Set<string>([
    '/dashboard',
    'Report',
    '/dashboard/reports/sales-report',
    '/dashboard/reports/customer-report',
    '/dashboard/reports/loyalty-redemptions',
    '/dashboard/reports/sales-summery-report',
    '/dashboard/reports/purchase-report',
    '/dashboard/reports/stock-report',
    '/dashboard/reports/all-shops',
    '/dashboard/reports/stock-comparison',
    '/dashboard/reports/activity-log',
    '/dashboard/reports/transfer-report',
    '/dashboard/reports/warehouse-report',
    '/dashboard/money/expenses',
    '/dashboard/money/salaries',
    '/dashboard/money/profit-loss',
    '/dashboard/tailor/report',
    '/dashboard/warehouse/balances',
    '/dashboard/warehouse/grn',
    'Settings',
    '/dashboard/settings/business-profile',
    '/dashboard/settings/localisation',
    '/dashboard/settings/manage-tax-rules',
    '/dashboard/settings/measurement-units',
    '/dashboard/settings/theme-settings',
    '/dashboard/settings/backup',
    '/dashboard/settings/shops',
    '/dashboard/settings/warehouses',
    '/dashboard/settings/sync-settings',
    '/dashboard/settings/loyalty-settings',
    '/dashboard/settings/tailor-style-options',
    '/dashboard/settings/notification-settings',
    '/dashboard/settings/fbr',
    'Employee Management',
    '/dashboard/employee/employee-list',
    '/dashboard/employee/add-employee',
  ]);

  // Head-Office-exclusive, even for a franchise admin whose "showAll"
  // fallback would otherwise reveal every path.
  const SUPER_ADMIN_ONLY = new Set<string>([
    '/dashboard/settings/shops',
    '/dashboard/settings/warehouses',
    '/dashboard/settings/sync-settings',
    '/dashboard/settings/loyalty-settings',
    '/dashboard/reports/all-shops',
    '/dashboard/reports/stock-comparison',
    '/dashboard/warehouse/balances',
    '/dashboard/reports/transfer-report',
    '/dashboard/reports/warehouse-report',
  ]);

  // Also open to any shop Head Office has flagged as a warehouse — not
  // exclusively Head Office itself.
  const WAREHOUSE_SHOP_MENUS = new Set<string>([
    '/dashboard/warehouse/add-stock',
    '/dashboard/warehouse/transfers',
    '/dashboard/warehouse/grn',
    'Warehouse',
  ]);

  // Core operations a warehouse needs are NOT warehouse-exclusive labels
  // (franchises use "Product"/"Manage Purchase" too) — so these can't go
  // in WAREHOUSE_SHOP_MENUS above, which also acts as a block-list for
  // everyone else. This is a grant-only list: if the shop is warehouse-
  // flagged, these always show, regardless of that account's individual
  // role checkboxes — so "warehouse has no purchase/product access"
  // can't happen just because an admin forgot to check every box.
  const WAREHOUSE_GUARANTEED_MENUS = new Set<string>([
    '/dashboard/warehouse/send-transfer',
    'Manage Purchase', 'Supplier', 'Purchase',
    '/dashboard/manage-purchase/supplier/add-supplier',
    '/dashboard/manage-purchase/supplier/manage-supplier',
    '/dashboard/manage-purchase/purchase/new-purchase',
    '/dashboard/manage-purchase/purchase/purchase-history',
    '/dashboard/manage-purchase/purchase/batch-stock',
    'Product', 'Category',
    '/dashboard/product/add-product',
    '/dashboard/product/manage-product',
    '/dashboard/product/edit-product',
    '/dashboard/product/barcode-print',
    '/dashboard/product/damage-product',
    '/dashboard/product/category/product-category',
    '/dashboard/product/category/sub-category',
    'Customer',
    '/dashboard/customer/add-customer',
    '/dashboard/customer/manage-customer',
    'Ledger',
  ]);

  // Menu style, remembered per browser. Simple (3 areas) by default; "full" is the original long menu.
  const [menuMode, setMenuModeState] = useState<'simple' | 'full'>('simple');
  const menuKey = `invexa:menu-mode:${(session?.user as any)?.id || ''}`; // per login on this device
  useEffect(() => { try { setMenuModeState(localStorage.getItem(menuKey) === 'full' ? 'full' : 'simple'); localStorage.removeItem('invexa:menu-mode'); } catch { /* storage blocked */ } }, [menuKey]);
  const setMenuMode = (m: 'simple' | 'full') => {
    setMenuModeState(m);
    try { localStorage.setItem(menuKey, m); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('invexa:menu-mode', { detail: m })); // the top bar simplifies itself too
  };

  const tailorOff = (session?.user as any)?.tenant_tailor === false;
  // FBR is opt-in per customer: shown only when the platform owner switched it on, and only to admins (showAll) / Head Office.
  const fbrOn = (session?.user as any)?.tenant_fbr === true;
  const instalmentsOn = (session?.user as any)?.tenant_instalments === true;
  const restaurantOn = (session?.user as any)?.tenant_restaurant === true;
  const bizFeatures = String((session?.user as any)?.tenant_features || '').split(',');
  const serialsOn = bizFeatures.includes('serials');
  const expiryOn = bizFeatures.includes('expiry');
  const rp = (path: string) => restaurantOn && (isSuperAdmin || showAll || roles.includes(path));
  const hasRole = (value: string) => {
    if (value === '/dashboard/settings/fbr') return fbrOn && (isSuperAdmin || isShopAdmin);
    if (value === 'Instalments' || value.startsWith('/dashboard/instalments')) { if (!instalmentsOn) return false; if (isSuperAdmin) return value !== '/dashboard/instalments/new'; return showAll || roles.includes(value) || (value === 'Instalments' && roles.some((r) => r.startsWith('/dashboard/instalments'))); }
    if (tailorOff && (value === 'Tailor' || value.toLowerCase().includes('tailor'))) return false;
    if (isSuperAdmin) return HEAD_OFFICE_MENUS.has(value);
    if (isWarehouseShop && (WAREHOUSE_SHOP_MENUS.has(value) || WAREHOUSE_GUARANTEED_MENUS.has(value))) return true;
    if (SUPER_ADMIN_ONLY.has(value) || WAREHOUSE_SHOP_MENUS.has(value)) return false;
    return showAll || roles.includes(value);
  };
  // warranty / guarantee: every business type except restaurant-only accounts
  const warrantyOn = !bizFeatures.includes('food') && (hasRole('/dashboard/order-process/warranty') || hasRole('/dashboard/order-process/manage-invoice'));
  // Money (every business type). Older restaurant permissions still count.
  const LEGACY_MONEY: Record<string, string> = { '/dashboard/money/expenses': '/dashboard/restaurant/expenses', '/dashboard/money/profit-loss': '/dashboard/restaurant/profit-loss' };
  const mp = (path: string) => hasRole(path) || (LEGACY_MONEY[path] ? roles.includes(LEGACY_MONEY[path]) : false);
  // Bakery (business type): baking, cake orders, recipes. "bakeonly" = every shop is a bakery → the menu is built around it.
  const bakeryOn = bizFeatures.includes('bakery');
  const bakeOnly = bakeryOn && bizFeatures.includes('bakeonly');
  const simpleKitchen = bizFeatures.includes('simplekitchen');
  const bp = (path: string) => bakeryOn && !isSuperAdmin && (showAll || roles.includes(path));
  const bakeryItems: Item[] = [
    { href: '/dashboard/order-process/new-order', label: 'Counter Sale', icon: 'fa fa-shopping-cart', show: hasRole('/dashboard/order-process/new-order') },
    { href: '/dashboard/bakery', label: "Today's Baking", icon: 'fa fa-fire', show: bp('/dashboard/bakery') },
    { href: '/dashboard/bakery/cake-orders', label: 'Cake Orders', icon: 'fa fa-birthday-cake', show: bp('/dashboard/bakery/cake-orders') },
    { href: '/dashboard/bakery/menu', label: 'Menu (items & ingredients)', icon: 'fa fa-book', show: bp('/dashboard/bakery/recipes') || bp('/dashboard/bakery/ingredients') },
    { href: '/dashboard/bakery/ingredients', label: 'Stock', icon: 'fa fa-cubes', show: bp('/dashboard/bakery/ingredients') || bp('/dashboard/bakery/recipes') },
    { href: '/dashboard/bakery/purchases', label: 'Purchases & Suppliers', icon: 'fa fa-file-text-o', show: bp('/dashboard/bakery/purchases') },
  ];
  const moneyItems: Item[] = [
    { href: '/dashboard/money/expenses', label: 'Expenses', icon: 'fa fa-money', show: mp('/dashboard/money/expenses') },
    { href: '/dashboard/money/salaries', label: 'Staff Salaries', icon: 'fa fa-briefcase', show: mp('/dashboard/money/salaries') },
    { href: '/dashboard/money/profit-loss', label: 'Profit & Loss', icon: 'fa fa-line-chart', show: mp('/dashboard/money/profit-loss') },
  ];

  // ── Simple menu (default): everything grouped under three areas — Sales, Purchase, Settings ──
  const canBilling = (isSuperAdmin || isShopAdmin) && Boolean((session?.user as any)?.tenant_id);
  type Item = { href: string; label: string; icon: string; show?: boolean } | { group: string };
  // Only the everyday screens. Everything else (categories, barcodes, transfers, network reports, theme…) is one
  // click away under "More options" (the full menu), so a new shop owner is not faced with 40 choices.
  const restaurantGroup = { title: 'Restaurant', icon: 'fa fa-cutlery', prefix: ['/dashboard/restaurant'], items: [
      { href: '/dashboard/restaurant', label: 'Tables & Orders', icon: 'fa fa-th', show: rp('/dashboard/restaurant') },
      { href: '/dashboard/restaurant/waiter', label: 'Waiter App', icon: 'fa fa-mobile', show: rp('/dashboard/restaurant/waiter') },
      { href: '/dashboard/restaurant/kitchen', label: 'Kitchen Screen', icon: 'fa fa-fire', show: rp('/dashboard/restaurant/kitchen') },
      { href: '/dashboard/restaurant/delivery', label: 'Delivery & Riders', icon: 'fa fa-motorcycle', show: rp('/dashboard/restaurant/delivery') },
      { href: '/dashboard/restaurant/rider', label: 'Rider App', icon: 'fa fa-road', show: restaurantOn && roles.includes('/dashboard/restaurant/rider') },
      { href: '/dashboard/restaurant/menu', label: 'Menu (dishes & ingredients)', icon: 'fa fa-book', show: rp('/dashboard/restaurant/recipes') || rp('/dashboard/restaurant/ingredients') },
      { href: '/dashboard/restaurant/ingredients', label: 'Stock', icon: 'fa fa-cubes', show: rp('/dashboard/restaurant/ingredients') || rp('/dashboard/restaurant/recipes') },
      { href: '/dashboard/restaurant/purchases', label: 'Purchases & Suppliers', icon: 'fa fa-file-text-o', show: rp('/dashboard/restaurant/purchases') },
      { href: '/dashboard/restaurant/setup', label: 'Tables Setup', icon: 'fa fa-cog', show: rp('/dashboard/restaurant/setup') },
    ] as Item[] }
  // Restaurant-only accounts (every shop is a restaurant): the menu is built around the restaurant — no shop-style
  // "New Sale", barcodes, warranty or instalments. Bills, refunds and reports still come from the same sales data.
  const foodMode = restaurantOn && bizFeatures.includes('food');
  const foodGroups: { title: string; icon: string; prefix: string[]; items: Item[] }[] = [
    { title: 'Restaurant', icon: 'fa fa-cutlery', prefix: ['/dashboard/restaurant', '/dashboard/order-process', '/dashboard/customer'], items: [
      { href: '/dashboard/restaurant', label: 'Tables & Orders', icon: 'fa fa-th', show: rp('/dashboard/restaurant') },
      { href: '/dashboard/restaurant/kitchen', label: 'Kitchen Screen', icon: 'fa fa-fire', show: rp('/dashboard/restaurant/kitchen') },
      { href: '/dashboard/restaurant/delivery', label: 'Delivery & Riders', icon: 'fa fa-motorcycle', show: rp('/dashboard/restaurant/delivery') },
      { href: '/dashboard/restaurant/waiter', label: 'Waiter App', icon: 'fa fa-mobile', show: rp('/dashboard/restaurant/waiter') },
      { href: '/dashboard/restaurant/rider', label: 'Rider App', icon: 'fa fa-road', show: restaurantOn && roles.includes('/dashboard/restaurant/rider') },
      { group: 'Bills' },
      { href: '/dashboard/order-process/manage-invoice', label: 'Bills & Receipts', icon: 'fa fa-list' },
      { href: '/dashboard/order-process/returns', label: 'Refunds', icon: 'fa fa-undo' },
      { href: '/dashboard/customer/manage-customer', label: 'Customers', icon: 'fa fa-users' },
    ] },
    { title: 'Menu', icon: 'fa fa-book', prefix: ['/dashboard/restaurant/menu', '/dashboard/restaurant/recipes', '/dashboard/product'], items: [
      { href: '/dashboard/restaurant/menu', label: 'Menu (dishes & ingredients)', icon: 'fa fa-cutlery' },
    ] },
    { title: 'Stock', icon: 'fa fa-cubes', prefix: ['/dashboard/restaurant/ingredients', '/dashboard/restaurant/purchases', '/dashboard/manage-purchase', '/dashboard/product/damage-product'], items: [
      { href: '/dashboard/restaurant/ingredients', label: 'Stock (ingredients & items)', icon: 'fa fa-cubes', show: rp('/dashboard/restaurant/ingredients') || rp('/dashboard/restaurant/recipes') },
      { href: '/dashboard/restaurant/purchases', label: 'Purchases & Suppliers', icon: 'fa fa-file-text-o', show: rp('/dashboard/restaurant/purchases') },
      { href: '/dashboard/product/damage-product', label: 'Wastage', icon: 'fa fa-trash' },
    ] },
    { title: 'Money & Reports', icon: 'fa fa-line-chart', prefix: ['/dashboard/reports/sales-report', '/dashboard/money'], items: [
      { href: '/dashboard/reports/sales-report', label: 'Sales Report', icon: 'fa fa-bar-chart' },
      ...moneyItems,
    ] },
    { title: 'Settings', icon: 'fa fa-cog', prefix: ['/dashboard/settings/business-profile', '/dashboard/settings/shops', '/dashboard/employee', '/dashboard/settings/printer-settings', '/dashboard/settings/fbr', '/dashboard/restaurant/setup', '/account'], items: [
      { href: '/dashboard/settings/business-profile', label: 'Restaurant Details', icon: 'fa fa-briefcase' },
      { href: '/dashboard/restaurant/setup', label: 'Tables, Charges & Timing', icon: 'fa fa-th', show: rp('/dashboard/restaurant/setup') },
      { href: '/dashboard/employee/employee-list', label: 'Staff (waiters, cooks, riders)', icon: 'fa fa-users' },
      { href: '/dashboard/settings/printer-settings', label: 'Printers', icon: 'fa fa-print' },
      { href: '/dashboard/settings/shops', label: 'Branches', icon: 'fa fa-building', show: isSuperAdmin },
      { href: '/dashboard/settings/shops', label: 'Try 2 restaurants (demo)', icon: 'fa fa-building', show: !isSuperAdmin && isShopAdmin && (session?.user as any)?.tenant_is_demo === true },
      { href: '/dashboard/settings/shops', label: 'Add a restaurant / business', icon: 'fa fa-building', show: !isSuperAdmin && isShopAdmin && (session?.user as any)?.tenant_is_demo !== true },
      { href: '/account/billing', label: 'Subscription', icon: 'fa fa-credit-card', show: canBilling },
      { href: '/dashboard/settings/fbr', label: 'Tax (FBR / PRA)', icon: 'fa fa-institution' },
      { href: '/account/security', label: 'Security', icon: 'fa fa-lock', show: isSuperAdmin || showAll },
    ] },
  ];
  const settingsGroup = { title: 'Settings', icon: 'fa fa-cog', prefix: ['/dashboard/settings/business-profile', '/dashboard/settings/shops', '/dashboard/employee', '/dashboard/settings/printer-settings', '/dashboard/settings/fbr', '/account'], items: [
      { href: '/dashboard/settings/business-profile', label: 'Shop Details', icon: 'fa fa-briefcase' },
      { href: '/dashboard/settings/shops', label: 'Branches', icon: 'fa fa-building', show: isSuperAdmin },
      { href: '/dashboard/settings/shops', label: 'Try 2 shops (demo)', icon: 'fa fa-building', show: !isSuperAdmin && isShopAdmin && (session?.user as any)?.tenant_is_demo === true },
      { href: '/dashboard/settings/shops', label: 'Add a shop / business', icon: 'fa fa-building', show: !isSuperAdmin && isShopAdmin && (session?.user as any)?.tenant_is_demo !== true },
      { href: '/dashboard/employee/employee-list', label: 'Staff', icon: 'fa fa-users' },
      { href: '/dashboard/settings/printer-settings', label: 'Printer', icon: 'fa fa-print' },
      { href: '/account/billing', label: 'Subscription', icon: 'fa fa-credit-card', show: canBilling },
      { href: '/dashboard/settings/fbr', label: 'FBR', icon: 'fa fa-institution' },
      { href: '/account/security', label: 'Security', icon: 'fa fa-lock', show: isSuperAdmin || showAll },
    ] as Item[] };
  // Bakery-only accounts: Bakery (counter, baking, cake orders, sales) · Stock · Money · Settings
  const bakeGroups: { title: string; icon: string; prefix: string[]; items: Item[] }[] = [
    { title: 'Bakery', icon: 'fa fa-birthday-cake', prefix: ['/dashboard/bakery', '/dashboard/order-process', '/dashboard/customer'], items: [
      ...bakeryItems.filter((it) => !('href' in it) || !['/dashboard/bakery/menu', '/dashboard/bakery/ingredients', '/dashboard/bakery/purchases'].includes(it.href)),
      { group: 'Sales' },
      { href: '/dashboard/order-process/manage-invoice', label: 'Sales History', icon: 'fa fa-list' },
      { href: '/dashboard/order-process/returns', label: 'Returns', icon: 'fa fa-undo' },
      { href: '/dashboard/customer/manage-customer', label: 'Customers', icon: 'fa fa-users' },
    ] },
    { title: 'Menu', icon: 'fa fa-book', prefix: ['/dashboard/bakery/menu', '/dashboard/bakery/recipes', '/dashboard/product'], items: [
      { href: '/dashboard/bakery/menu', label: 'Menu (items & ingredients)', icon: 'fa fa-book' },
    ] },
    { title: 'Stock', icon: 'fa fa-cubes', prefix: ['/dashboard/bakery/ingredients', '/dashboard/bakery/purchases', '/dashboard/manage-purchase', '/dashboard/product/damage-product'], items: [
      { href: '/dashboard/bakery/ingredients', label: 'Stock (ingredients & items)', icon: 'fa fa-cubes', show: bp('/dashboard/bakery/ingredients') || bp('/dashboard/bakery/recipes') },
      { href: '/dashboard/bakery/purchases', label: 'Purchases & Suppliers', icon: 'fa fa-file-text-o', show: bp('/dashboard/bakery/purchases') },
      { href: '/dashboard/product/damage-product', label: 'Wastage', icon: 'fa fa-trash' },
    ] },
    { title: 'Money', icon: 'fa fa-money', prefix: ['/dashboard/money', '/dashboard/reports/sales-report'], items: [
      { href: '/dashboard/reports/sales-report', label: 'Sales Report', icon: 'fa fa-bar-chart' },
      ...moneyItems,
    ] },
    settingsGroup,
  ];
  const groups: { title: string; icon: string; prefix: string[]; items: Item[] }[] = foodMode ? foodGroups : bakeOnly ? bakeGroups : [
    ...(restaurantOn ? [restaurantGroup] : []),
    ...(bakeryOn ? [{ title: 'Bakery', icon: 'fa fa-birthday-cake', prefix: ['/dashboard/bakery'], items: bakeryItems.filter((it) => !('href' in it) || it.href !== '/dashboard/order-process/new-order') }] : []),
    { title: 'Sales', icon: 'fa fa-shopping-cart', prefix: ['/dashboard/order-process', '/dashboard/instalments', '/dashboard/customer', '/dashboard/tailor/new-order', '/dashboard/tailor/orders', '/dashboard/reports/sales-report'], items: [
      { href: '/dashboard/order-process/new-order', label: 'New Sale', icon: 'fa fa-plus-circle' },
      { href: '/dashboard/instalments', label: 'Instalments', icon: 'fa fa-calendar', show: instalmentsOn && hasRole('/dashboard/instalments') },
      { href: '/dashboard/order-process/manage-invoice', label: 'Sales History', icon: 'fa fa-list' },
      { href: '/dashboard/order-process/returns', label: 'Returns', icon: 'fa fa-undo' },
      { href: '/dashboard/order-process/warranty', label: 'Warranty Check', icon: 'fa fa-shield', show: warrantyOn },
      { href: '/dashboard/order-process/warranty/claims', label: 'Warranty Claims', icon: 'fa fa-wrench', show: warrantyOn },
      { href: '/dashboard/customer/manage-customer', label: 'Customers', icon: 'fa fa-users' },
      { href: '/dashboard/tailor/orders', label: 'Tailor Orders', icon: 'fa fa-scissors', show: !tailorOff && hasRole('/dashboard/tailor/orders') },
      { href: '/dashboard/reports/sales-report', label: 'Sales Report', icon: 'fa fa-bar-chart' },
    ] },
    { title: 'Purchase', icon: 'fa fa-truck', prefix: ['/dashboard/manage-purchase'], items: [
      { href: '/dashboard/manage-purchase/purchase/new-purchase', label: 'New Purchase', icon: 'fa fa-plus-circle' },
      { href: '/dashboard/manage-purchase/purchase/purchase-history', label: 'Purchase History', icon: 'fa fa-history' },
      { href: '/dashboard/manage-purchase/supplier/manage-supplier', label: 'Suppliers', icon: 'fa fa-building' },
    ] },
    { title: 'Products', icon: 'fa fa-cubes', prefix: ['/dashboard/product', '/dashboard/reports/stock-report'], items: [
      { href: '/dashboard/product/manage-product', label: 'All Products', icon: 'fa fa-cube' },
      { href: '/dashboard/product/add-product', label: 'Add Product', icon: 'fa fa-plus-circle' },
      { href: '/dashboard/product/category/product-category', label: 'Categories', icon: 'fa fa-tags' },
      { href: '/dashboard/reports/stock-report', label: 'Stock Report', icon: 'fa fa-bar-chart' },
      { href: '/dashboard/product/barcode-print', label: 'Barcode Labels', icon: 'fa fa-barcode' },
      { href: '/dashboard/product/expiry-report', label: 'Expiry Report', icon: 'fa fa-clock-o', show: expiryOn && hasRole('/dashboard/product/manage-product') },
      { href: '/dashboard/product/damage-product', label: 'Damaged Stock', icon: 'fa fa-trash' },
    ] },
    { title: 'Money', icon: 'fa fa-money', prefix: ['/dashboard/money'], items: moneyItems },
    { title: 'Settings', icon: 'fa fa-cog', prefix: ['/dashboard/settings/business-profile', '/dashboard/settings/shops', '/dashboard/employee', '/dashboard/settings/printer-settings', '/dashboard/settings/fbr', '/account'], items: [
      { href: '/dashboard/settings/business-profile', label: 'Shop Details', icon: 'fa fa-briefcase' },
      { href: '/dashboard/settings/shops', label: 'Branches', icon: 'fa fa-building', show: isSuperAdmin },
      { href: '/dashboard/settings/shops', label: 'Try 2 shops (demo)', icon: 'fa fa-building', show: !isSuperAdmin && isShopAdmin && (session?.user as any)?.tenant_is_demo === true },
      { href: '/dashboard/settings/shops', label: 'Add a shop / business', icon: 'fa fa-building', show: !isSuperAdmin && isShopAdmin && (session?.user as any)?.tenant_is_demo !== true },
      { href: '/dashboard/employee/employee-list', label: 'Staff', icon: 'fa fa-users' },
      { href: '/dashboard/settings/printer-settings', label: 'Printer', icon: 'fa fa-print' },
      { href: '/account/billing', label: 'Subscription', icon: 'fa fa-credit-card', show: canBilling },
      { href: '/dashboard/settings/fbr', label: 'FBR', icon: 'fa fa-institution' },
      { href: '/account/security', label: 'Security', icon: 'fa fa-lock', show: isSuperAdmin || showAll },
    ] },
  ];
  const visible = (it: Item) => !('group' in it) && (it.show !== undefined ? it.show : hasRole(it.href));
  const switchLink = (to: 'simple' | 'full') => (
    <li>
      <a href="#" onClick={(e) => { e.preventDefault(); setMenuMode(to); }} data-testid="menu-mode-toggle" style={{ fontSize: 12, opacity: 0.75, background: 'transparent', borderTop: '1px solid rgba(255,255,255,0.08)', marginTop: 8 }}>
        <i className={to === 'full' ? 'fa fa-ellipsis-h' : 'fa fa-th-large'}></i><span>{to === 'full' ? 'More options' : 'Simple menu'}</span>
      </a>
    </li>
  );

  if (variant === 'dock') {
    // the same groups and permissions as the sidebar, drawn as the floating dock
    const dockGroups = groups.map((g) => ({ ...g, items: g.items.filter((it) => !('group' in it) && visible(it)) as { href: string; label: string; icon: string }[] })).filter((g) => g.items.length > 0)
    return <Dock groups={dockGroups} showHome={hasRole('/dashboard')} />
  }

  if (menuMode === 'simple') {
    return (
      <ul className="sidebar-menu" data-menu-mode="simple" data-food={foodMode ? '1' : undefined}>
        {hasRole('/dashboard') && (
          <li className={pathname === '/dashboard' ? 'active' : undefined}>
            <Link href="/dashboard"><i className="fa fa-home"></i><span>Home</span></Link>
          </li>
        )}
        {groups.map((g) => {
          // drop sub-headings that have nothing visible under them
          const rows: Item[] = []
          g.items.forEach((it, i) => {
            if ('group' in it) { const next = g.items.slice(i + 1); const end = next.findIndex((x) => 'group' in x); if ((end < 0 ? next : next.slice(0, end)).some(visible)) rows.push(it) }
            else if (visible(it)) rows.push(it)
          })
          if (!rows.some((r) => !('group' in r))) return null
          return (
            <Section key={g.title} title={g.title} icon={<i className={g.icon}></i>} prefix={g.prefix}>
              {rows.map((it) => 'group' in it
                ? <li key={'g' + it.group} style={{ padding: '8px 15px 2px 30px', fontSize: 10, letterSpacing: 1.2, color: '#8a97b5', textTransform: 'uppercase', pointerEvents: 'none' }}>{it.group}</li>
                : <NavLink key={it.href} href={it.href} icon={<i className={it.icon}></i>} label={it.label} />)}
            </Section>
          )
        })}
        {switchLink('full')}
      </ul>
    );
  }

  return (
    <ul className="sidebar-menu">
      {switchLink('simple')}

      {/* Dashboard */}
      {hasRole('/dashboard') && (
        <li className={pathname === '/dashboard' ? 'active' : undefined}>
          <Link href="/dashboard"><i className="fa fa-dashboard"></i><span>Dashboard</span></Link>
        </li>
      )}

      {/* Order Process */}
      {hasRole('Order Process') && (
        <>
          <GroupLabel>Store</GroupLabel>
          <Section title="Order Process" icon={<i className="glyphicon glyphicon-shopping-cart"></i>} prefix="/dashboard/order-process">
          {hasRole('/dashboard/order-process/new-order') && (
            <NavLink href="/dashboard/order-process/new-order" icon={<i className="fa fa-cart-plus"></i>} label="New Order" />
          )}
          {hasRole('/dashboard/order-process/manage-order') && (
            <NavLink href="/dashboard/order-process/manage-order" icon={<i className="glyphicon glyphicon-th-list"></i>} label="Manage Order" />
          )}
          {hasRole('/dashboard/order-process/manage-invoice') && (
            <NavLink href="/dashboard/order-process/manage-invoice" icon={<i className="glyphicon glyphicon-list-alt"></i>} label="Manage Invoice" />
          )}
          {warrantyOn && (
            <NavLink href="/dashboard/order-process/warranty" icon={<i className="fa fa-shield"></i>} label="Warranty Check & Claims" />
          )}
          {hasRole('/dashboard/order-process/returns') && (
            <NavLink href="/dashboard/order-process/returns" icon={<i className="fa fa-undo"></i>} label={<>Returns &amp; Exchanges</>} />
          )}
        </Section>
        </>
      )}
      {/* Restaurant (optional module) */}
      {restaurantOn && (
        <Section title="Restaurant" icon={<i className="fa fa-cutlery"></i>} prefix={['/dashboard/restaurant', '/waiter']}>
          {(restaurantGroup.items as any[]).filter((it) => it.show).map((it) => <NavLink key={it.href} href={it.href} icon={<i className={it.icon}></i>} label={it.label} />)}
        </Section>
      )}

      {/* Instalments (optional module) */}
      {hasRole('Instalments') && (
        <Section title="Instalments" icon={<i className="fa fa-calendar"></i>} prefix="/dashboard/instalments">
          {hasRole('/dashboard/instalments/new') && <NavLink href="/dashboard/instalments/new" icon={<i className="fa fa-plus-square"></i>} label="New Instalment Sale" />}
          {hasRole('/dashboard/instalments') && <NavLink href="/dashboard/instalments" icon={<i className="fa fa-money"></i>} label="Recovery" />}
          {hasRole('/dashboard/instalments/plans') && <NavLink href="/dashboard/instalments/plans" icon={<i className="fa fa-list"></i>} label="All Plans" />}
          {hasRole('/dashboard/instalments/settings') && <NavLink href="/dashboard/instalments/settings" icon={<i className="fa fa-bell"></i>} label="Reminders" />}
        </Section>
      )}

      {hasRole('Tailor') && (
        <Section title="Tailor" icon={<i className="fa fa-scissors"></i>} prefix="/dashboard/tailor">
          {hasRole('/dashboard/tailor/new-order') && (
            <NavLink href="/dashboard/tailor/new-order" icon={<i className="fa fa-plus-square"></i>} label="New Tailor Order" />
          )}
          {hasRole('/dashboard/tailor/orders') && (
            <NavLink href="/dashboard/tailor/orders" icon={<i className="glyphicon glyphicon-th-list"></i>} label="Manage Tailor Orders" />
          )}
          {hasRole('/dashboard/tailor/customers') && (
            <NavLink href="/dashboard/tailor/customers" icon={<i className="fa fa-users"></i>} label="Tailor Customers" />
          )}
          {hasRole('/dashboard/tailor/report') && (
            <NavLink href="/dashboard/tailor/report" icon={<i className="fa fa-bar-chart"></i>} label="Tailor Report" />
          )}
        </Section>
      )}

      {/* Warehouse — operational, for warehouse-flagged shops only. Head Office never sees this section at all; it gets the same data as reports instead (Transfer Report, Franchise Balances under Reports). */}
      {hasRole('Warehouse') && (
        <>
          <GroupLabel>Inventory</GroupLabel>
          <Section title="Warehouse" icon={<i className="fa fa-truck"></i>} prefix="/dashboard/warehouse">
          {hasRole('/dashboard/warehouse/add-stock') && (
            <NavLink href="/dashboard/warehouse/add-stock" icon={<i className="fa fa-plus-square"></i>} label="Add Stock" />
          )}
          {hasRole('/dashboard/warehouse/send-transfer') && (
            <NavLink href="/dashboard/warehouse/send-transfer" icon={<i className="fa fa-paper-plane"></i>} label={isWarehouseShop ? "Send Stock Transfer" : "Send Damage Return"} />
          )}
          {hasRole('/dashboard/warehouse/transfers') && (
            <NavLink href="/dashboard/warehouse/transfers" icon={<i className="glyphicon glyphicon-th-list"></i>} label="Manage Transfers" />
          )}
          {hasRole('/dashboard/warehouse/grn') && (
            <NavLink href="/dashboard/warehouse/grn" icon={<i className="fa fa-file-text-o"></i>} label="Goods Receive Notes" />
          )}
        </Section>
        </>
      )}

      {/* Manage Purchase */}
      {hasRole('Manage Purchase') && (
        <Section title="Manage Purchase" icon={<i className="fa fa-truck"></i>} prefix="/dashboard/manage-purchase">
          {hasRole('Supplier') && (
            <Section title="Supplier" icon={<i className="glyphicon glyphicon-gift"></i>} prefix="/dashboard/manage-purchase/supplier">
              {hasRole('/dashboard/manage-purchase/supplier/add-supplier') && (
                <NavLink href="/dashboard/manage-purchase/supplier/add-supplier" icon={<i className="glyphicon glyphicon-plus"></i>} label="Add Supplier" />
              )}
              {hasRole('/dashboard/manage-purchase/supplier/manage-supplier') && (
                <NavLink href="/dashboard/manage-purchase/supplier/manage-supplier" icon={<i className="glyphicon glyphicon-briefcase"></i>} label="Manage Supplier" />
              )}
            </Section>
          )}

          {hasRole('Purchase') && (
            <Section title="Purchase" icon={<i className="glyphicon glyphicon-credit-card"></i>} prefix="/dashboard/manage-purchase/purchase">
              {hasRole('/dashboard/manage-purchase/purchase/new-purchase') && (
                <NavLink href="/dashboard/manage-purchase/purchase/new-purchase" icon={<i className="glyphicon glyphicon-shopping-cart"></i>} label="New Purchase" />
              )}
              {hasRole('/dashboard/manage-purchase/purchase/purchase-history') && (
                <NavLink href="/dashboard/manage-purchase/purchase/purchase-history" icon={<i className="glyphicon glyphicon-th-list"></i>} label="Purchase History" />
              )}
              {hasRole('/dashboard/manage-purchase/purchase/batch-stock') && (
                <NavLink href="/dashboard/manage-purchase/purchase/batch-stock" icon={<i className="fa fa-cubes"></i>} label="Batch Stock" />
              )}
            </Section>
          )}
        </Section>
      )}

      {/* Product */}
      {hasRole('Product') && (
        <Section title="Product" icon={<i className="glyphicon glyphicon-th-large"></i>} prefix="/dashboard/product">
          {hasRole('/dashboard/product/add-product') && (
            <NavLink href="/dashboard/product/add-product" icon={<i className="glyphicon glyphicon-plus"></i>} label="Add Product" />
          )}
          {hasRole('/dashboard/product/manage-product') && (
            <NavLink href="/dashboard/product/manage-product" icon={<i className="glyphicon glyphicon-th-list"></i>} label="Manage Product" />
          )}
          {hasRole('/dashboard/product/barcode-print') && (
            <NavLink href="/dashboard/product/barcode-print" icon={<i className="glyphicon glyphicon-barcode"></i>} label="Barcode Print" />
          )}
          {hasRole('/dashboard/product/damage-product') && (
            <NavLink href="/dashboard/product/damage-product" icon={<i className="glyphicon glyphicon-trash"></i>} label="Damage Product" />
          )}

          {/* Category */}
          {hasRole('Category') && (
            <Section title="Category" icon={<i className="glyphicon glyphicon-indent-left"></i>} prefix="/dashboard/product/category">
              {hasRole('/dashboard/product/category/product-category') && (
                <NavLink href="/dashboard/product/category/product-category" icon={<i className="glyphicon glyphicon-tag"></i>} label="Product Category" />
              )}
              {hasRole('/dashboard/product/category/sub-category') && (
                <NavLink href="/dashboard/product/category/sub-category" icon={<i className="glyphicon glyphicon-tags"></i>} label="Sub Category" />
              )}
            </Section>
          )}
        </Section>
      )}

      {/* Customer */}
      {hasRole('Customer') && (
        <>
          <GroupLabel>People</GroupLabel>
          <Section title="Customer" icon={<i className="glyphicon glyphicon-user"></i>} prefix="/dashboard/customer">
          {hasRole('/dashboard/customer/add-customer') && (
            <NavLink href="/dashboard/customer/add-customer" icon={<i className="glyphicon glyphicon-plus"></i>} label="Add Customer" />
          )}
          {hasRole('/dashboard/customer/manage-customer') && (
            <NavLink href="/dashboard/customer/manage-customer" icon={<i className="glyphicon glyphicon-th-list"></i>} label="Manage Customer" />
          )}
        </Section>
        </>
      )}

      {hasRole('Ledger') && (
        <Section title="Ledger" icon={<i className="glyphicon glyphicon-book"></i>} prefix="/dashboard/ledger">
          <NavLink href="/dashboard/ledger" icon={<i className="glyphicon glyphicon-book"></i>} label="New Ledger" />
        </Section>
      )}

      {/* Money */}
      {moneyItems.some(visible) && (
        <Section title="Money" icon={<i className="fa fa-money"></i>} prefix="/dashboard/money">
          {(moneyItems as { href: string; label: string; icon: string; show?: boolean }[]).filter(visible).map((it) => <NavLink key={it.href} href={it.href} icon={<i className={it.icon}></i>} label={it.label} />)}
        </Section>
      )}

      {/* Reports */}
      {hasRole('Report') && (
        <>
          <GroupLabel>Insights</GroupLabel>
          <Section title="Report" icon={<i className="glyphicon glyphicon-signal"></i>} prefix="/dashboard/reports">

          {(hasRole('/dashboard/reports/sales-report') || hasRole('/dashboard/reports/sales-summery-report') || hasRole('/dashboard/reports/purchase-report') || hasRole('/dashboard/reports/customer-report') || hasRole('/dashboard/reports/loyalty-redemptions')) && (
            <Section title="Sales & Purchases" icon={<i className="fa fa-bar-chart"></i>} prefix={["/dashboard/reports/sales-report", "/dashboard/reports/sales-summery-report", "/dashboard/reports/purchase-report", "/dashboard/reports/customer-report", "/dashboard/reports/loyalty-redemptions"]}>
              {hasRole('/dashboard/reports/sales-report') && (
                <NavLink href="/dashboard/reports/sales-report" icon={<i className="fa fa-bar-chart"></i>} label="Sales Report" />
              )}
              {hasRole('/dashboard/reports/customer-report') && (
                <NavLink href="/dashboard/reports/customer-report" icon={<i className="fa fa-users"></i>} label="Customer Report" />
              )}
              {hasRole('/dashboard/reports/loyalty-redemptions') && (
                <NavLink href="/dashboard/reports/loyalty-redemptions" icon={<i className="fa fa-credit-card"></i>} label="Loyalty Redemptions" />
              )}
              {hasRole('/dashboard/reports/sales-summery-report') && (
                <NavLink href="/dashboard/reports/sales-summery-report" icon={<i className="fa fa-circle-o"></i>} label="Sales Summery Report" />
              )}
              {hasRole('/dashboard/reports/purchase-report') && (
                <NavLink href="/dashboard/reports/purchase-report" icon={<i className="fa fa-line-chart"></i>} label="Purchase Report" />
              )}
            </Section>
          )}

          {(hasRole('/dashboard/reports/stock-report') || hasRole('/dashboard/reports/stock-comparison')) && (
            <Section title="Inventory" icon={<i className="fa fa-file-o"></i>} prefix={["/dashboard/reports/stock-report", "/dashboard/reports/stock-comparison"]}>
              {hasRole('/dashboard/reports/stock-report') && (
                <NavLink href="/dashboard/reports/stock-report" icon={<i className="fa fa-file-o"></i>} label="Stock Report" />
              )}
              {expiryOn && <NavLink href="/dashboard/product/expiry-report" icon={<i className="fa fa-clock-o"></i>} label="Expiry Report" />}
              {hasRole('/dashboard/reports/stock-comparison') && (
                <NavLink href="/dashboard/reports/stock-comparison" icon={<i className="fa fa-sliders"></i>} label="Stock Comparison" />
              )}
            </Section>
          )}

          {(hasRole('/dashboard/reports/all-shops') || hasRole('/dashboard/reports/transfer-report') || hasRole('/dashboard/reports/warehouse-report') || hasRole('/dashboard/warehouse/balances') || hasRole('/dashboard/tailor/report') || hasRole('/dashboard/warehouse/grn')) && (
            <Section title="Network" icon={<i className="fa fa-globe"></i>} prefix={["/dashboard/reports/all-shops", "/dashboard/reports/transfer-report", "/dashboard/reports/warehouse-report", "/dashboard/warehouse/balances", "/dashboard/tailor/report", "/dashboard/warehouse/grn"]}>
              {hasRole('/dashboard/reports/all-shops') && (
                <NavLink href="/dashboard/reports/all-shops" icon={<i className="fa fa-globe"></i>} label="All Franchises Report" />
              )}
              {hasRole('/dashboard/tailor/report') && (
                <NavLink href="/dashboard/tailor/report" icon={<i className="fa fa-scissors"></i>} label="Tailor Report" />
              )}
              {hasRole('/dashboard/reports/transfer-report') && (
                <NavLink href="/dashboard/reports/transfer-report" icon={<i className="fa fa-exchange"></i>} label="Transfer Report" />
              )}
              {hasRole('/dashboard/reports/warehouse-report') && (
                <NavLink href="/dashboard/reports/warehouse-report" icon={<i className="fa fa-building"></i>} label="Warehouse Report" />
              )}
              {hasRole('/dashboard/warehouse/grn') && (
                <NavLink href="/dashboard/warehouse/grn" icon={<i className="fa fa-file-text-o"></i>} label="Goods Receive Notes" />
              )}
              {hasRole('/dashboard/warehouse/balances') && (
                <NavLink href="/dashboard/warehouse/balances" icon={<i className="fa fa-sliders"></i>} label="Franchise Balances" />
              )}
            </Section>
          )}

          {hasRole('/dashboard/reports/activity-log') && (
            <NavLink href="/dashboard/reports/activity-log" icon={<i className="fa fa-shield"></i>} label="Activity Log" />
          )}
        </Section>
        </>
      )}

      {/* Settings */}
      {hasRole('Settings') && (
        <>
          <GroupLabel>Configuration</GroupLabel>
          <Section title="Settings" icon={<i className="fa fa-cogs"></i>} prefix="/dashboard/settings">

          <Section title="Business" icon={<i className="glyphicon glyphicon-briefcase"></i>} prefix={["/dashboard/settings/business-profile", "/dashboard/settings/localisation"]}>
            {hasRole('/dashboard/settings/business-profile') && (
              <NavLink href="/dashboard/settings/business-profile" icon={<i className="glyphicon glyphicon-briefcase"></i>} label="Business Profile" />
            )}
            {hasRole('/dashboard/settings/localisation') && (
              <NavLink href="/dashboard/settings/localisation" icon={<i className="fa fa-globe"></i>} label="Localisation" />
            )}
          </Section>

          <Section title="Catalog & Operations" icon={<i className="glyphicon glyphicon-list-alt"></i>} prefix={["/dashboard/settings/manage-tax-rules", "/dashboard/settings/measurement-units", "/dashboard/settings/printer-settings", "/dashboard/settings/tailor-style-options"]}>
            {hasRole('/dashboard/settings/manage-tax-rules') && (
              <NavLink href="/dashboard/settings/manage-tax-rules" icon={<i className="glyphicon glyphicon-credit-card"></i>} label="Manage Tax Rules" />
            )}
            {hasRole('/dashboard/settings/measurement-units') && (
              <NavLink href="/dashboard/settings/measurement-units" icon={<i className="glyphicon glyphicon-scale"></i>} label="Measurement Units" />
            )}
            {hasRole('/dashboard/settings/printer-settings') && (
              <NavLink href="/dashboard/settings/printer-settings" icon={<i className="glyphicon glyphicon-print"></i>} label="Printer Settings" />
            )}
            {hasRole('/dashboard/settings/tailor-style-options') && (
              <NavLink href="/dashboard/settings/tailor-style-options" icon={<i className="fa fa-scissors"></i>} label="Tailor Style Options" />
            )}
          </Section>

          {(hasRole('/dashboard/settings/shops') || hasRole('/dashboard/settings/warehouses') || hasRole('/dashboard/settings/sync-settings') || hasRole('/dashboard/settings/loyalty-settings')) && (
            <Section title="Network" icon={<i className="fa fa-sitemap"></i>} prefix={["/dashboard/settings/shops", "/dashboard/settings/warehouses", "/dashboard/settings/sync-settings", "/dashboard/settings/loyalty-settings"]}>
              {hasRole('/dashboard/settings/shops') && (
                <NavLink href="/dashboard/settings/shops" icon={<i className="glyphicon glyphicon-globe"></i>} label="Manage Franchises" />
              )}
              {hasRole('/dashboard/settings/warehouses') && (
                <NavLink href="/dashboard/settings/warehouses" icon={<i className="fa fa-truck"></i>} label="Manage Warehouses" />
              )}
              {hasRole('/dashboard/settings/sync-settings') && (
                <NavLink href="/dashboard/settings/sync-settings" icon={<i className="fa fa-exchange"></i>} label="Sync Settings" />
              )}
              {hasRole('/dashboard/settings/loyalty-settings') && (
                <NavLink href="/dashboard/settings/loyalty-settings" icon={<i className="fa fa-star"></i>} label="Loyalty Settings" />
              )}
            </Section>
          )}

          <Section title="System" icon={<i className="fa fa-sliders"></i>} prefix={["/dashboard/settings/theme-settings", "/dashboard/settings/backup", "/dashboard/settings/notification-settings", "/dashboard/settings/fbr"]}>
            {hasRole('/dashboard/settings/theme-settings') && (
              <NavLink href="/dashboard/settings/theme-settings" icon={<i className="glyphicon glyphicon-tint"></i>} label="Theme Settings" />
            )}
            {hasRole('/dashboard/settings/backup') && (
              <NavLink href="/dashboard/settings/backup" icon={<i className="glyphicon glyphicon-save"></i>} label={<>Backup &amp; Restore</>} />
            )}
            {hasRole('/dashboard/settings/notification-settings') && (
              <NavLink href="/dashboard/settings/notification-settings" icon={<i className="fa fa-bell"></i>} label="Notification Settings" />
            )}
            {(isSuperAdmin || isShopAdmin) && (session?.user as any)?.tenant_id && (
              <NavLink href="/account/billing" icon={<i className="fa fa-credit-card"></i>} label="Subscription & Billing" />
            )}
            {hasRole('/dashboard/settings/fbr') && (
              <NavLink href="/dashboard/settings/fbr" icon={<i className="fa fa-institution"></i>} label="FBR (Tax POS)" />
            )}
          </Section>

        </Section>
        </>
      )}

      {/* Employee Management */}
      {hasRole('Employee Management') && (
        <Section title="Employee Management" icon={<i className="entypo-users"></i>} prefix="/dashboard/employee">
          {hasRole('/dashboard/employee/employee-list') && (
            <NavLink href="/dashboard/employee/employee-list" icon={<i className="fa fa-users"></i>} label="Employee List" />
          )}
          {hasRole('/dashboard/employee/add-employee') && (
            <NavLink href="/dashboard/employee/add-employee" icon={<i className="entypo-user-add"></i>} label="Add Employee" />
          )}
        </Section>
      )}
    </ul>
  );
}

/* ───────────── Floating dock ─────────────
   The menu as a glass dock at the bottom of the screen (Header → Look: Dock / Auto-hide dock / Sidebar).
   A group with several screens opens a panel above the dock. On screens with their own buttons along the bottom
   (New Sale, New Purchase, restaurant) it shrinks to one round button at the bottom-left. */
type DockGroup = { title: string; icon: string; prefix: string[]; items: { href: string; label: string; icon: string }[] }
const SHORT: Record<string, string> = { 'Stock & Purchase': 'Stock', 'Money & Reports': 'Money', 'Menu & Recipes': 'Menu' }
const BUSY = ['/dashboard/order-process/new-order', '/dashboard/manage-purchase/purchase/new-purchase', '/dashboard/instalments/new']
const slug = (t: string) => t.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')

export function Dock({ groups, showHome }: { groups: DockGroup[]; showHome: boolean }) {
  const pathname = usePathname() || ''
  const { look, setLook, ready } = useLook()
  const [open, setOpen] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [peek, setPeek] = useState(false) // auto-hide: shown while the mouse is near the bottom or after a tap
  const on = ready && look.nav !== 'sidebar'
  const busy = BUSY.includes(pathname) || pathname === '/dashboard/restaurant' || pathname.startsWith('/dashboard/restaurant/kitchen')
  const auto = look.nav === 'autohide'

  useEffect(() => { setOpen(null); setExpanded(false); setPeek(false) }, [pathname])
  useEffect(() => {
    if (!on) { document.body.classList.remove('nav-dock'); return }
    document.body.classList.add('nav-dock')
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(null); setPeek(false) } }
    window.addEventListener('keydown', k)
    return () => { document.body.classList.remove('nav-dock'); window.removeEventListener('keydown', k) }
  }, [on])
  // auto-hide: reveal when the pointer comes to the bottom edge, hide again a moment after it leaves
  useEffect(() => {
    if (!on || !auto || busy) return
    let t: ReturnType<typeof setTimeout> | null = null
    const m = (e: MouseEvent) => {
      const near = e.clientY > window.innerHeight - 90
      if (near) { if (t) { clearTimeout(t); t = null } setPeek(true) }
      else if (!t) t = setTimeout(() => { setPeek(false); t = null }, 900)
    }
    window.addEventListener('mousemove', m)
    return () => { window.removeEventListener('mousemove', m); if (t) clearTimeout(t) }
  }, [on, auto, busy])

  if (!on) return null
  const activeGroup = groups.find((g) => g.prefix.some((p) => pathname.startsWith(p)))?.title
  const panel = groups.find((g) => g.title === open)
  const mini = busy && !expanded
  const hidden = !busy && auto && !peek && !open

  return (
    <>
      <style>{DOCK_CSS}</style>
      {panel && <div className="dock-scrim" onClick={() => setOpen(null)} />}
      {panel && (
        <div className={`dock-panel ${busy ? 'dock-panel-left' : ''}`} role="menu" aria-label={panel.title} data-testid="dock-panel">
          <div className="dock-panel-title"><i className={panel.icon} /> {panel.title}</div>
          <div className="dock-panel-grid">
            {panel.items.map((it) => (
              <Link key={it.href + it.label} href={it.href} className={`dock-link ${pathname === it.href ? 'on' : ''}`} role="menuitem">
                <span className="dock-link-ic"><i className={it.icon} /></span>{it.label}
              </Link>
            ))}
          </div>
        </div>
      )}
      {mini && <button type="button" className="dock-mini" aria-label="Open menu" title="Menu" data-testid="dock-mini" onClick={() => setExpanded(true)}><i className="fa fa-th-large" /></button>}
      {!mini && hidden && (
        <button type="button" className="dock-handle" data-testid="dock-handle" aria-label="Show menu" onClick={() => setPeek(true)}><i className="fa fa-bars" /> Menu</button>
      )}
      {!mini && (
        <nav className={`dock ${busy ? 'dock-left' : ''} ${hidden ? 'dock-hidden' : ''}`} aria-label="Main menu" data-testid="dock" aria-hidden={hidden || undefined}>
          {showHome && (
            <Link href="/dashboard" className={`dock-btn ${pathname === '/dashboard' ? 'on' : ''}`} data-testid="dock-home" tabIndex={hidden ? -1 : undefined}><i className="fa fa-home" /><span>Home</span></Link>
          )}
          {groups.map((g) => {
            const one = g.items.length === 1 ? g.items[0] : null
            const cls = `dock-btn ${activeGroup === g.title ? 'on' : ''} ${open === g.title ? 'open' : ''}`
            const label = SHORT[g.title] || g.title
            return one
              ? <Link key={g.title} href={one.href} className={cls} data-testid={`dock-${slug(g.title)}`} tabIndex={hidden ? -1 : undefined}><i className={g.icon} /><span>{label}</span></Link>
              : <button key={g.title} type="button" className={cls} data-testid={`dock-${slug(g.title)}`} aria-expanded={open === g.title} tabIndex={hidden ? -1 : undefined} onClick={() => setOpen(open === g.title ? null : g.title)}><i className={g.icon} /><span>{label}</span></button>
          })}
          <span className="dock-sep" aria-hidden="true" />
          {busy
            ? <button type="button" className="dock-btn dock-small" aria-label="Hide menu" onClick={() => { setExpanded(false); setOpen(null) }}><i className="fa fa-times" /><span>Hide</span></button>
            : auto
              ? <button type="button" className="dock-btn dock-small" data-testid="dock-pin" title="Keep the menu always visible" onClick={() => setLook({ nav: 'dock' })}><i className="fa fa-thumb-tack" /><span>Keep</span></button>
              : <button type="button" className="dock-btn dock-small" data-testid="dock-hide" title="Hide the menu — it comes back when you move to the bottom edge or tap “Menu”" onClick={() => { setPeek(false); setLook({ nav: 'autohide' }) }}><i className="fa fa-angle-double-down" /><span>Hide</span></button>}
        </nav>
      )}
    </>
  )
}

const DOCK_CSS = `
body.nav-dock .main-sidebar{display:none !important}
body.nav-dock .right-side,body.nav-dock .content-wrapper,body.nav-dock .main-footer{margin-left:0 !important}
body.nav-dock .right-side{padding-bottom:104px}
.dock{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:1040;display:flex;align-items:center;gap:4px;padding:7px;border-radius:24px;
  background:rgba(15,20,40,.84);backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);
  border:1px solid rgba(255,255,255,.14);box-shadow:0 18px 50px rgba(15,23,42,.35),inset 0 1px 0 rgba(255,255,255,.08);max-width:calc(100vw - 24px);overflow-x:auto;
  transition:transform .25s ease,opacity .25s ease}
.dock.dock-hidden{transform:translate(-50%,calc(100% + 30px));opacity:0;pointer-events:none}
.dock.dock-left{left:18px;transform:none}
.dock-btn{min-width:64px;height:58px;border-radius:17px;border:none;background:transparent;color:#AEB6CC !important;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;
  font:600 11.5px/1 inherit;font-family:inherit;text-decoration:none !important;padding:0 10px;cursor:pointer;transition:background .15s,color .15s,transform .15s;flex:none}
.dock-btn i{font-size:20px}
.dock-btn.dock-small{min-width:52px}.dock-btn.dock-small i{font-size:16px}
.dock-btn:hover{background:rgba(255,255,255,.08);color:#fff !important;transform:translateY(-2px)}
.dock-btn:focus-visible,.dock-link:focus-visible,.dock-mini:focus-visible,.dock-handle:focus-visible{outline:3px solid var(--ix-c,#22D3EE);outline-offset:2px}
.dock-btn.on{background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777));color:#fff !important;box-shadow:0 8px 22px var(--ix-glow,rgba(219,39,119,.4))}
.dock-btn.open{background:rgba(255,255,255,.14);color:#fff !important}
.dock-sep{width:1px;height:34px;background:rgba(255,255,255,.14);margin:0 4px;flex:none}
.dock-mini{position:fixed;left:18px;bottom:18px;z-index:1040;width:56px;height:56px;border-radius:18px;border:1px solid rgba(255,255,255,.2);color:#fff;font-size:20px;cursor:pointer;
  background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777));box-shadow:0 12px 30px var(--ix-glow,rgba(219,39,119,.4))}
.dock-handle{position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:1040;height:34px;padding:0 16px;border-radius:999px;border:1px solid rgba(255,255,255,.18);
  background:rgba(15,20,40,.78);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);color:#E8EBF5;font:600 12.5px inherit;font-family:inherit;cursor:pointer;box-shadow:0 8px 24px rgba(15,23,42,.25);display:inline-flex;align-items:center;gap:8px}
.dock-scrim{position:fixed;inset:0;z-index:1038;background:rgba(15,23,42,.18)}
.dock-panel{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:1039;width:min(560px,calc(100vw - 24px));padding:16px;border-radius:22px;box-sizing:border-box;
  background:rgba(15,20,40,.92);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 60px rgba(15,23,42,.4);color:#fff;animation:dockUp .16s ease-out}
.dock-panel.dock-panel-left{left:18px;transform:none;animation:none}
@keyframes dockUp{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}
.dock-panel-title{font-weight:700;font-size:12.5px;color:#AEB6CC;letter-spacing:.5px;text-transform:uppercase;margin:0 4px 10px}
.dock-panel-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.dock-link{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:14px;color:#E8EBF5 !important;font-weight:600;font-size:14px;text-decoration:none !important}
.dock-link:hover{background:rgba(255,255,255,.08)}
.dock-link.on{background:rgba(255,255,255,.12)}
.dock-link-ic{width:34px;height:34px;border-radius:11px;display:inline-flex;align-items:center;justify-content:center;background:rgba(255,255,255,.08);font-size:15px;flex:none}
.dock-link.on .dock-link-ic{background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777))}
@media (max-width:640px){.dock{bottom:10px;border-radius:20px}.dock-btn{min-width:0;height:54px;padding-left:7px !important;padding-right:7px !important;font-size:10.5px !important}.dock{gap:2px !important;padding-left:6px !important;padding-right:6px !important}.dock-panel{bottom:84px}.dock-panel-grid{grid-template-columns:1fr}.dock-sep{display:none}}
@media print{.dock,.dock-mini,.dock-handle,.dock-panel,.dock-scrim{display:none !important}}
`
