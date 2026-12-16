import { TablesSetup } from '@/components/Restaurant/RestaurantAdmin'
import { KitchenStockCard } from '@/components/Bakery/BakeryPages'

export default function Page() {
  return <div className="right-side" suppressHydrationWarning style={{ padding: 12, minHeight: 700 }}><TablesSetup /><div style={{ marginTop: 14 }}><KitchenStockCard place="restaurant" /></div></div>
}
