-- Purchase invoices with what was paid and what is still owed to the supplier.
ALTER TABLE `tbl_purchase`
  ADD COLUMN `discount` DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `amount_paid` DECIMAL(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `due_date` DATE NULL,
  ADD COLUMN `note` TEXT NULL;
-- purchases saved before this were paid in full
UPDATE `tbl_purchase` SET `amount_paid` = `grand_total`;
-- kitchen items are kept in grams / ml, so a purchase line's rate needs more decimals
ALTER TABLE `tbl_purchase_product` MODIFY `unit_price` DECIMAL(14, 4) NOT NULL;

-- Money paid to suppliers (when buying, or later against what is owed).
CREATE TABLE `tbl_supplier_payment` (
  `payment_id` INT NOT NULL AUTO_INCREMENT,
  `shop_id` INT NOT NULL,
  `supplier_id` INT NOT NULL,
  `purchase_id` INT NULL,
  `amount` DECIMAL(12, 2) NOT NULL,
  `method` VARCHAR(20) NOT NULL DEFAULT 'cash',
  `note` VARCHAR(300) NULL,
  `paid_on` DATE NOT NULL,
  `created_by` VARCHAR(100) NOT NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  PRIMARY KEY (`payment_id`),
  INDEX `tbl_supplier_payment_shop_id_idx` (`shop_id`),
  INDEX `tbl_supplier_payment_supplier_id_idx` (`supplier_id`),
  INDEX `tbl_supplier_payment_purchase_id_idx` (`purchase_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
