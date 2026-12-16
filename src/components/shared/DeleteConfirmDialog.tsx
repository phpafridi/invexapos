'use client'
import React, { useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

/**
 * The one delete dialog used everywhere. Before the red button works the person must
 *  • type the confirm word (default "delete"), and
 *  • write WHY they are deleting (sent to the server and kept in the Activity Log).
 * The server checks the permission again (see lib/secureDelete.ts) — this dialog is only the first lock.
 */
export default function DeleteConfirmDialog({
  open,
  onOpenChange,
  title = 'Confirm Delete',
  description,
  onConfirm,
  confirmWord = 'delete',
  confirmLabel = 'Delete',
  askReason = true,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: string
  description: React.ReactNode
  onConfirm: (reason: string) => void | Promise<void>
  /** ask for a reason (default yes) */
  askReason?: boolean
  confirmWord?: string
  confirmLabel?: string
}) {
  const [typed, setTyped] = useState('')
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const canConfirm = typed.trim().toLowerCase() === confirmWord.toLowerCase() && (!askReason || reason.trim().length >= 3)

  const handleOpenChange = (next: boolean) => {
    if (!next) { setTyped(''); setReason('') }
    onOpenChange(next)
  }

  const handleConfirm = async () => {
    if (!canConfirm || confirming) return
    setConfirming(true)
    try {
      await onConfirm(reason.trim())
    } finally {
      setConfirming(false)
      setTyped('')
      setReason('')
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {askReason && (
          <div style={{ marginTop: 8 }}>
            <label style={{ fontSize: 13, color: '#6b7280', display: 'block', marginBottom: 4 }}>
              Reason for deleting <span style={{ color: '#B91C1C' }}>*</span> <span style={{ fontSize: 12 }}>(kept in the Activity Log)</span>
            </label>
            <input
              type="text"
              className="form-control"
              data-testid="delete-reason"
              value={reason}
              maxLength={300}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. entered twice by mistake"
              autoFocus
            />
          </div>
        )}
        <div style={{ marginTop: 8 }}>
          <label style={{ fontSize: 13, color: '#6b7280', display: 'block', marginBottom: 4 }}>
            Type <strong>{confirmWord}</strong> to confirm
          </label>
          <input
            type="text"
            className="form-control"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={confirmWord}
            data-testid="delete-confirm-word"
            autoFocus={!askReason}
            onKeyDown={(e) => { if (e.key === 'Enter' && canConfirm) handleConfirm() }}
          />
        </div>
        <DialogFooter className="flex justify-end gap-2" style={{ marginTop: 12 }}>
          <Button variant="outline" onClick={() => handleOpenChange(false)}>Cancel</Button>
          <Button variant="destructive" data-testid="delete-confirm-btn" disabled={!canConfirm || confirming} onClick={handleConfirm}>
            {confirming ? 'Deleting...' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
