import RestaurantPOS from '@/components/Restaurant/RestaurantPOS'

// Waiter app: open on a phone (works from the browser; add to home screen). Takes orders and sends KOTs; no payments.
export default function Page() {
  return <div className="right-side" suppressHydrationWarning style={{ padding: 12, minHeight: 700 }}><RestaurantPOS mode="waiter" /></div>
}
