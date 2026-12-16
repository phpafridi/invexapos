'use client'
import { useEffect } from 'react'
import { getCompanyFavicon } from '../components/OrderProcess/actions/FetchCompanyDetails'

export default function DynamicFavicon() {
  useEffect(() => {
    // anonymous pages (login/landing) have no tenant, so this simply finds no icon
    getCompanyFavicon().catch(() => null).then((favicon) => {
      if (!favicon) return
      const href = `/api/uploads/${encodeURIComponent(favicon)}`
      let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement | null
      if (!link) {
        link = document.createElement('link')
        link.rel = 'icon'
        document.head.appendChild(link)
      }
      link.href = href
    })
  }, [])

  return null
}
