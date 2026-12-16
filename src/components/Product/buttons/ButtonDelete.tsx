'use client'
import React, { useState } from 'react';
import { deleteProductById } from '../actions/deleteProductById';
import DeleteConfirmDialog from '@/components/shared/DeleteConfirmDialog';
import { toast } from 'sonner';

export default function ButtonDelete({ id, onSucess }: { id: number, onSucess: () => void; }) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const handleDelete = async (reason: string) => {
    try {
      const r = await deleteProductById(id, reason);
      if (!r.success) { toast.error(r.error); return; }
      if (r.success && (r as any).data?.deactivated) { toast.success('This product has sales / purchase history, so it was DEACTIVATED (hidden) instead of deleted — old invoices stay correct.'); setIsDialogOpen(false); onSucess(); return; }
      toast.success('Product deleted!');
      setIsDialogOpen(false);
      onSucess();
    } catch (error) {
      console.error(error);
      toast.error('Delete failed — check your connection and try again.');
    }
  };


  return (
    <>
      <button className="btn btn-danger btn-xs" onClick={() => setIsDialogOpen(true)} title="Delete" data-toggle="tooltip" data-placement="top">
        <i className="fa fa-trash-o"></i>
      </button>

      <DeleteConfirmDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        description="Are you sure you want to delete this product? This action cannot be undone."
        onConfirm={handleDelete}
      />
    </>
  );
}
