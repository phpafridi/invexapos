import ManageProduct from '@/components/Product/ManageProduct'
import React from 'react'

export default function page() {
  return (
        <>
    
           <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
              <ManageProduct />
           </div>
    
    </>
  )
}
