import AddCustomer from '@/components/Customer/AddCustomer'
import React from 'react'

export default function page() {
  return (
    <>
    
           <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
              <AddCustomer />
           </div>
    
    </>
  )
}
