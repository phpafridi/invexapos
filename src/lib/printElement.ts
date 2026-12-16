'use client'
import { printElementAs, type DocKind } from './print/thermal'
/** Prints one part of the page on the printer chosen for this kind of document in Settings → Printer (thermal by default). */
export function printElement(id: string, title = 'Print', kind: DocKind = 'invoice'): boolean {
  if (!document.getElementById(id)) return false
  void printElementAs(kind, id, title)
  return true
}
