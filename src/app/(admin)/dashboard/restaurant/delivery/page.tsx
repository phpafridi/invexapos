import DeliveryDispatch from '@/components/Restaurant/DeliveryDispatch'

// Delivery dispatch board (counter / dispatcher): kitchen → rider → door, riders and their cash.
export default function Page() {
  return <div className="right-side" suppressHydrationWarning style={{ padding: 12, minHeight: 700, background: '#eef2f7' }}><DeliveryDispatch /></div>
}
