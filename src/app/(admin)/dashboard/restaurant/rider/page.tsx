import RiderApp from '@/components/Restaurant/RiderApp'

// Rider App: riders open it on their phone (browser → Add to Home screen).
export default function Page() {
  return <div className="right-side" suppressHydrationWarning style={{ padding: 10, minHeight: 700 }}><RiderApp /></div>
}
