import PurchaseHistory from '@/components/ManagePurchase/PurchaseHistory'
import React from 'react'

export default function page() {
  return (
        <>
    
           <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
              <PurchaseHistory />
           </div>
    
    </>
  )
}
