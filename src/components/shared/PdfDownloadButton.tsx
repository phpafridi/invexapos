'use client'
// Builds a PDF only when the button is clicked.
// (react-pdf's <PDFDownloadLink> rebuilds the whole PDF in the background on EVERY change to the page — each filter
// change or keystroke — which made report pages slow and could crash them when the data changed mid-build.)
import React, { useState } from 'react'
import { toast } from 'sonner'

type Props = {
  /** Called only on click, so the PDF document isn't built until it's needed. */
  document: () => React.ReactElement
  fileName: string
  className?: string
  style?: React.CSSProperties
  /** Plain link look (for invoice pages) instead of a button. */
  asLink?: boolean
  children?: React.ReactNode
  busyText?: string
  'data-testid'?: string
}

export default function PdfDownloadButton({ document: makeDoc, fileName, className, style, asLink, children, busyText = 'Preparing…', ...rest }: Props) {
  const [busy, setBusy] = useState(false)
  const run = async (e: React.MouseEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const { pdf } = await import('@react-pdf/renderer')
      const blob = await pdf(makeDoc() as any).toBlob()
      const a = window.document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = fileName
      window.document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    } catch (err) {
      console.error('PDF failed', err)
      toast.error('Could not make the PDF')
    } finally {
      setBusy(false)
    }
  }
  const label = busy ? busyText : (children ?? 'Download PDF')
  if (asLink) return <a href="#" onClick={run} className={className} style={style} aria-busy={busy} data-testid={rest['data-testid']}>{label}</a>
  return <button type="button" onClick={run} className={className} style={style} disabled={busy} data-testid={rest['data-testid']}>{label}</button>
}
