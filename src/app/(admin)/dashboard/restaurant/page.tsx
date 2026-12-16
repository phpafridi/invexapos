import RestaurantPOS from '@/components/Restaurant/RestaurantPOS'

export default function Page() {
  return <div className="right-side" suppressHydrationWarning style={{ padding: 12, minHeight: 700 }}><RestaurantPOS mode="counter" /></div>
}
