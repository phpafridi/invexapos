'use client'
import { useEffect, useState } from 'react'

/** The platform owner's message to every customer (Platform → Settings → All customers → Announcement). Can be hidden per message. */
export default function AnnouncementBar() {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/public/settings').then(r => r.json()).then(j => {
      const a: string | null = j?.data?.announcement || null
      let hidden = ''
      try { hidden = localStorage.getItem('invexa:announcement-hidden') || '' } catch {}
      if (a && hidden !== a) setText(a)
    }).catch(() => {})
  }, [])
  if (!text) return null
  return (
    <div role="status" data-testid="announcement" className="no-print" style={{ background: '#4f46e5', color: '#fff', padding: '7px 40px 7px 14px', fontSize: 13, textAlign: 'center', position: 'relative', zIndex: 1040 }}>
      📢 {text}
      <button type="button" aria-label="Hide" onClick={() => { try { localStorage.setItem('invexa:announcement-hidden', text) } catch {}; setText(null) }}
        style={{ position: 'absolute', right: 10, top: 4, border: 'none', background: 'transparent', color: '#fff', fontSize: 18, lineHeight: 1 }}>×</button>
    </div>
  )
}
