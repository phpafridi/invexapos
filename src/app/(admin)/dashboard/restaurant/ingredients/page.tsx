import KitchenStock from '@/components/Restaurant/KitchenStockScreen'

export default function Page() {
  return <div className="right-side" suppressHydrationWarning style={{ padding: 12, minHeight: 700 }}><KitchenStock place="restaurant" /></div>
}
