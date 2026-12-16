'use client'

import React, { useState } from 'react';
import { DeleteCustomer } from "../actions/DeleteCustomer";
import DeleteConfirmDialog from '@/components/shared/DeleteConfirmDialog';
import { toast } from 'sonner';

export default function DeleteCustomerButton({ customerCode, onSucess }: { customerCode: number, onSucess: () => void; }) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const handleDelete = async (reason: string) => {
    try {
      const r = await DeleteCustomer(customerCode, reason);
      if (!r.success) { toast.error(r.error); return; }
      toast.success('Customer deleted!');
      setIsDialogOpen(false);
      onSucess();
    } catch (error) {
      console.error(error);
      toast.error('Delete failed — check your connection and try again.');
    }
  };


  return (
    <>
      <button onClick={() => setIsDialogOpen(true)} className="btn btn-xs btn-danger"><i className="glyphicon glyphicon-trash"></i></button>

      <DeleteConfirmDialog
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        description="Are you sure you want to delete this customer? This action cannot be undone."
        onConfirm={handleDelete}
      />
    </>
  )
}
