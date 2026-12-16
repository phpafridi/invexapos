import NewOrder from '@/components/OrderProcess/NewOrder'
import FoodOnly from '@/components/Restaurant/FoodOnly'
import React, { Suspense } from 'react'

export default function page() {
  return (
    <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
      <Suspense fallback={null}>
        <FoodOnly><NewOrder /></FoodOnly>
      </Suspense>
    </div>
  )
}
