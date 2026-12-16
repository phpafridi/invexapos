'use client'
// One line to make any delete button secure: const del = useDeleteConfirm(); … del.ask({...}); … {del.dialog}
// The person must type "delete" and give a reason; `run` gets the reason and sends it to the server.
import React, { useCallback, useState } from 'react'
import DeleteConfirmDialog from './DeleteConfirmDialog'

export type DeleteAsk = {
  title?: string
  description: React.ReactNode
  confirmLabel?: string
  askReason?: boolean
  /** do the delete; return false to keep the dialog open (e.g. the server refused) */
  run: (reason: string) => Promise<boolean | void> | boolean | void
}

export function useDeleteConfirm() {
  const [req, setReq] = useState<DeleteAsk | null>(null)
  const ask = useCallback((r: DeleteAsk) => setReq(r), [])
  const dialog = (
    <DeleteConfirmDialog
      open={!!req}
      onOpenChange={(o) => { if (!o) setReq(null) }}
      title={req?.title || 'Confirm delete'}
      description={req?.description ?? ''}
      confirmLabel={req?.confirmLabel || 'Delete'}
      askReason={req?.askReason ?? true}
      onConfirm={async (reason) => { if (!req) return; const ok = await req.run(reason); if (ok !== false) setReq(null) }}
    />
  )
  return { ask, dialog }
}
