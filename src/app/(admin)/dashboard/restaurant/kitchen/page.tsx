import KitchenDisplay from '@/components/Restaurant/KitchenDisplay'

// Kitchen Display: open on the kitchen TV / tablet (press Full screen).
export default function Page() {
  return <div className="right-side" suppressHydrationWarning style={{ padding: 12, minHeight: 700, background: '#0f172a' }}><KitchenDisplay /></div>
}
