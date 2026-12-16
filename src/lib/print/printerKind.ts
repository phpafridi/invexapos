// Server-safe: is a saved printer a LABEL printer (only barcode / QR labels) or a document printer?
// "Default" is per kind — making the label printer default must not take the default away from the receipt printer.
const LABELS = new Set(['barcode', 'qr'])

export function printerKind(layoutJson: string | null | undefined, appliesTo?: string | null): 'label' | 'doc' {
  let docs: string[] = []
  try { const l = JSON.parse(layoutJson || '{}'); if (Array.isArray(l?.documents)) docs = l.documents.map(String) } catch { /* old row */ }
  if (!docs.length && appliesTo && appliesTo !== 'all') docs = [appliesTo]
  return docs.length > 0 && docs.every(d => LABELS.has(d)) ? 'label' : 'doc'
}

/** Ids of this shop's other printers of the same kind (to clear their "default"). */
export function sameKindIds(rows: { printer_id: number; layout_json: string; applies_to: string }[], kind: 'label' | 'doc', exceptId?: number): number[] {
  return rows.filter(r => r.printer_id !== exceptId && printerKind(r.layout_json, r.applies_to) === kind).map(r => r.printer_id)
}
