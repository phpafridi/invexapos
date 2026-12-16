-- Refund deduction: amount kept back when refunding (a discount/deduction on the refund).
ALTER TABLE `tbl_return` ADD COLUMN `refund_deduction` DECIMAL(10,2) NOT NULL DEFAULT 0;
