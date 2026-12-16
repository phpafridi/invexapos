'use client'
import React, { useState } from 'react';
import { deleteTaxRuleId } from '../actions/DeleteTaxRuleId';
import DeleteConfirmDialog from '@/components/shared/DeleteConfirmDialog';
import { toast } from 'sonner';

export default function DeleteTaxRuleButton({ id, onSucess }: { id: number, onSucess: () => void; }) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const handleDelete = async (reason: string) => {
    try {
      const r = await deleteTaxRuleId(id, reason);
      if (!r.success) { toast.error(r.error); return; }
      toast.success('Tax rule deleted!');
      setIsDialogOpen(false);
      onSucess();
    } catch (error) {
      console.error(error);
      toast.error('Delete failed — check your connection and try again.');
    }
  };


  return (
    <>
      <button className="btn btn-danger btn-xs" onClick={() => setIsDialogOpen(true)} title="Delete" data-toggle="tooltip" data-placement="top"><i className="fa fa-trash-o"></i></button>

      <DeleteConfirmDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        description="Are you sure you want to delete this tax rule? This action cannot be undone."
        onConfirm={handleDelete}
      />
    </>
  )
}
