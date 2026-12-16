import { warrantyEnd as warrantyEndAny } from './warranty'
// Business types. Each shop (branch) has one; it decides which optional modules switch on, the starter categories /
// sizes / units, the demo sample data, and a few type-only screens (warranty check for electronics, expiry for
// pharmacies). Pure data — safe to import from client and server.

export type BusinessType = 'general' | 'superstore' | 'pharmacy' | 'electronics' | 'clothes' | 'shoes' | 'tailor' | 'restaurant' | 'bakery'

export type BusinessTypeInfo = {
  key: BusinessType
  label: string
  icon: string         // font-awesome 4 class
  emoji: string
  blurb: string
  modules: { restaurant?: boolean; tailor?: boolean; bakery?: boolean }
  features: { serials?: boolean; expiry?: boolean; sizes?: boolean }
  categories: string[]
  attributeSets: string[]   // product option names offered when adding products (e.g. Size, Color)
}

export const BUSINESS_TYPES: BusinessTypeInfo[] = [
  { key: 'superstore', emoji: '🛒', label: 'Super Store / Grocery', icon: 'fa fa-shopping-cart', blurb: 'Kiryana, mart, general store — barcode scanning, kg / litre / pack.',
    modules: {}, features: {}, categories: ['Grocery', 'Beverages', 'Dairy', 'Snacks', 'Household', 'Personal Care'], attributeSets: ['Brand', 'Pack Size'] },
  { key: 'pharmacy', emoji: '💊', label: 'Medical Store / Pharmacy', icon: 'fa fa-medkit', blurb: 'Medicines with batch and expiry alerts, generic names.',
    modules: {}, features: { expiry: true }, categories: ['Tablets', 'Syrups', 'Injections', 'Drops', 'Ointments', 'Surgical', 'Baby Care'], attributeSets: ['Generic Name', 'Company', 'Strength'] },
  { key: 'electronics', emoji: '📱', label: 'Electronics & Mobiles', icon: 'fa fa-mobile', blurb: 'IMEI / serial number on every sale, warranty and warranty check.',
    modules: {}, features: { serials: true }, categories: ['Mobiles', 'Accessories', 'Laptops', 'Home Appliances', 'Audio'], attributeSets: ['Brand', 'Model', 'Color', 'Storage'] },
  { key: 'clothes', emoji: '👕', label: 'Clothes & Garments', icon: 'fa fa-suitcase', blurb: 'Sizes and colours, seasonal stock.',
    modules: {}, features: { sizes: true }, categories: ['Men', 'Women', 'Kids', 'Unstitched', 'Accessories'], attributeSets: ['Size', 'Color', 'Fabric'] },
  { key: 'shoes', emoji: '👟', label: 'Shoes & Footwear', icon: 'fa fa-paw', blurb: 'Shoe sizes and colours for every article.',
    modules: {}, features: { sizes: true }, categories: ['Men', 'Women', 'Kids', 'Sports', 'Sandals & Chappal'], attributeSets: ['Size', 'Color', 'Article No'] },
  { key: 'tailor', emoji: '🧵', label: 'Tailor / Boutique', icon: 'fa fa-scissors', blurb: 'Stitching orders, measurements, delivery dates.',
    modules: { tailor: true }, features: {}, categories: ['Stitching', 'Fabric', 'Accessories'], attributeSets: ['Fabric', 'Color'] },
  { key: 'restaurant', emoji: '🍽️', label: 'Restaurant / Cafe / Fast Food', icon: 'fa fa-cutlery', blurb: 'Tables, kitchen tickets (KOT), waiter app, delivery, recipes.',
    modules: { restaurant: true }, features: {}, categories: ['Starters', 'Main Course', 'BBQ', 'Fast Food', 'Drinks', 'Desserts', 'Raw Material'], attributeSets: [] },
  { key: 'bakery', emoji: '🎂', label: 'Bakery & Sweets', icon: 'fa fa-birthday-cake', blurb: 'Daily baking from recipes, leftovers and wastage, cake orders with advance.',
    modules: { bakery: true }, features: {}, categories: ['Bread & Rusk', 'Cakes & Pastries', 'Biscuits & Cookies', 'Mithai / Sweets', 'Savoury (Patties, Samosa)', 'Drinks', 'Raw Material'], attributeSets: ['Weight', 'Flavour'] },
  { key: 'general', emoji: '🏪', label: 'Other / General Shop', icon: 'fa fa-th-large', blurb: 'Any other business — everything works, nothing extra.',
    modules: {}, features: {}, categories: ['General'], attributeSets: ['Brand', 'Color'] },
]

export const BUSINESS_TYPE_KEYS = BUSINESS_TYPES.map(b => b.key)
export const isBusinessType = (v: unknown): v is BusinessType => typeof v === 'string' && (BUSINESS_TYPE_KEYS as string[]).includes(v)
export const businessType = (v: unknown): BusinessTypeInfo => BUSINESS_TYPES.find(b => b.key === v) || BUSINESS_TYPES.find(b => b.key === 'general')!
export const normalizeBusinessType = (v: unknown): BusinessType => (isBusinessType(v) ? v : 'general')

/** Features of an account = what any of its shops needs. */
export function featuresFor(types: string[]) {
  const infos = types.map(businessType)
  return {
    serials: infos.some(i => i.features.serials),
    expiry: infos.some(i => i.features.expiry),
    sizes: infos.some(i => i.features.sizes),
    restaurant: infos.some(i => i.modules.restaurant),
    tailor: infos.some(i => i.modules.tailor),
    bakery: infos.some(i => i.modules.bakery),
  }
}

/** Warranty end date for a sale (months), or null when the product has no warranty. Kept for older callers. */
export function warrantyEnd(saleDate: Date | string, months: number | null | undefined, unit: string = 'months'): Date | null {
  return warrantyEndAny(saleDate, months, unit)
}
