-- Warranty / guarantee for every business type: type, period unit and terms on products; a label on each sale line;
-- warranty claims (faulty item received → sent to company → ready → returned to customer).
ALTER TABLE `tbl_product`
  ADD COLUMN `warranty_type` VARCHAR(12) NOT NULL DEFAULT 'warranty',
  ADD COLUMN `warranty_unit` VARCHAR(8) NOT NULL DEFAULT 'months',
  ADD COLUMN `warranty_terms` VARCHAR(300) NOT NULL DEFAULT '';
ALTER TABLE `tbl_order_details`
  ADD COLUMN `warranty_label` VARCHAR(80) NULL;
-- existing sales with a warranty date get a label
UPDATE `tbl_order_details` SET `warranty_label` = 'Warranty' WHERE `warranty_until` IS NOT NULL AND `warranty_label` IS NULL;

CREATE TABLE `tbl_warranty_claim` (
  `claim_id` INT NOT NULL AUTO_INCREMENT,
  `shop_id` INT NOT NULL,
  `claim_no` VARCHAR(30) NOT NULL,
  `order_id` INT NULL,
  `order_details_id` INT NULL,
  `order_number` VARCHAR(60) NOT NULL DEFAULT '',
  `product_id` INT NULL,
  `product_name` VARCHAR(200) NOT NULL,
  `serial_no` VARCHAR(300) NOT NULL DEFAULT '',
  `customer_name` VARCHAR(120) NOT NULL DEFAULT '',
  `customer_phone` VARCHAR(30) NOT NULL DEFAULT '',
  `warranty_label` VARCHAR(80) NOT NULL DEFAULT '',
  `warranty_until` DATE NULL,
  `in_warranty` BOOLEAN NOT NULL DEFAULT true,
  `problem` VARCHAR(500) NOT NULL,
  `item_condition` VARCHAR(300) NOT NULL DEFAULT '',
  `action` VARCHAR(12) NOT NULL DEFAULT 'repair',
  `status` VARCHAR(12) NOT NULL DEFAULT 'received',
  `sent_to` VARCHAR(120) NOT NULL DEFAULT '',
  `resolution` VARCHAR(300) NOT NULL DEFAULT '',
  `replacement_serial` VARCHAR(120) NOT NULL DEFAULT '',
  `from_stock` BOOLEAN NOT NULL DEFAULT false,
  `charges` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `received_by` VARCHAR(120) NOT NULL DEFAULT '',
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0) ON UPDATE CURRENT_TIMESTAMP(0),
  `sent_at` TIMESTAMP(0) NULL,
  `ready_at` TIMESTAMP(0) NULL,
  `closed_at` TIMESTAMP(0) NULL,
  UNIQUE INDEX `tbl_warranty_claim_shop_id_claim_no_key`(`shop_id`, `claim_no`),
  INDEX `tbl_warranty_claim_shop_id_status_idx`(`shop_id`, `status`),
  PRIMARY KEY (`claim_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
