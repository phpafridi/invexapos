import AddProduct from '@/components/Product/AddProduct'
import React from 'react'

export default function page() {
  return (
        <>
    
           <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
              <AddProduct />
           </div>
    
    </>
  )
}
