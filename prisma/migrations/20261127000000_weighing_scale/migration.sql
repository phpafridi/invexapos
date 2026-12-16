-- Weighing-scale barcodes (labels printed by the shop's scale: item code + price or weight inside the barcode).
-- Settings per shop (JSON), and each product's scale item code (PLU).
ALTER TABLE `tbl_business_profile` ADD COLUMN `scale_barcode` TEXT NULL;
ALTER TABLE `tbl_product` ADD COLUMN `scale_code` VARCHAR(10) NULL;
CREATE INDEX `tbl_product_scale_code_idx` ON `tbl_product`(`scale_code`);

-- Weighed goods are sold in grams: quantities on the selling side go from 0.1 to 0.001 (existing values are kept).
ALTER TABLE `tbl_inventory` MODIFY `product_quantity` DECIMAL(12,3) NOT NULL;
ALTER TABLE `tbl_order_details` MODIFY `product_quantity` DECIMAL(12,3) NOT NULL;
ALTER TABLE `tbl_return_item` MODIFY `qty` DECIMAL(12,3) NOT NULL;
ALTER TABLE `tbl_purchase_batch` MODIFY `qty` DECIMAL(12,3) NOT NULL, MODIFY `qty_remaining` DECIMAL(12,3) NOT NULL;
ALTER TABLE `tbl_rest_ticket_item` MODIFY `qty` DECIMAL(12,3) NOT NULL;
