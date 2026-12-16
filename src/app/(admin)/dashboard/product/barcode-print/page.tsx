import BarcodePrint from '@/components/Product/BarcodePrint'
import React from 'react'

export default function page() {
  return (
        <>
    
           <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
              <BarcodePrint />
           </div>
    
    </>
  )
}
