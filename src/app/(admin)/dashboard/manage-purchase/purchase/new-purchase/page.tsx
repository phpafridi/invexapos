import AddSupplier from '@/components/ManagePurchase/AddSupplier'
import NewPurchase from '@/components/ManagePurchase/NewPurchase'
import React from 'react'

export default function page() {
  return (
        <>
    
           <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
              <NewPurchase />
           </div>
    
    </>
  )
}
