import ManageCustomer from '@/components/Customer/ManageCustomer'
import React from 'react'

export default function page() {
  return (
        <>
    
           <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
              <ManageCustomer />
           </div>
    
    </>
  )
}
