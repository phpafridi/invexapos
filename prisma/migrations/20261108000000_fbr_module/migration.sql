-- Optional FBR (Pakistan) POS invoice reporting. New customers start with it OFF; the platform owner switches it on per customer.
ALTER TABLE `tbl_tenant` ADD COLUMN `fbr_enabled` BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE `tbl_fbr_setting` (
  `fbr_setting_id` INTEGER NOT NULL AUTO_INCREMENT,
  `shop_id` INTEGER NOT NULL,
  `active` BOOLEAN NOT NULL DEFAULT false,
  `environment` VARCHAR(12) NOT NULL DEFAULT 'sandbox',
  `pos_id` VARCHAR(40) NOT NULL DEFAULT '',
  `token_enc` TEXT NULL,
  `seller_ntn` VARCHAR(30) NULL,
  `seller_name` VARCHAR(150) NULL,
  `endpoint_url` VARCHAR(300) NULL,
  `default_pct_code` VARCHAR(20) NOT NULL DEFAULT '0000.0000',
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  UNIQUE INDEX `tbl_fbr_setting_shop_id_key`(`shop_id`),
  PRIMARY KEY (`fbr_setting_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_fbr_invoice` (
  `fbr_invoice_id` INTEGER NOT NULL AUTO_INCREMENT,
  `shop_id` INTEGER NOT NULL,
  `source_key` VARCHAR(40) NOT NULL,
  `kind` VARCHAR(12) NOT NULL,
  `order_id` INTEGER NULL,
  `return_id` INTEGER NULL,
  `usin` VARCHAR(60) NOT NULL,
  `ref_usin` VARCHAR(60) NULL,
  `status` VARCHAR(12) NOT NULL DEFAULT 'pending',
  `attempts` INTEGER NOT NULL DEFAULT 0,
  `next_attempt_at` TIMESTAMP(0) NULL,
  `fbr_invoice_number` VARCHAR(80) NULL,
  `response_code` VARCHAR(20) NULL,
  `response_text` TEXT NULL,
  `last_error` TEXT NULL,
  `payload_json` LONGTEXT NOT NULL,
  `submitted_at` TIMESTAMP(0) NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  UNIQUE INDEX `tbl_fbr_invoice_source_key_key`(`source_key`),
  INDEX `tbl_fbr_invoice_shop_id_status_idx`(`shop_id`, `status`),
  INDEX `tbl_fbr_invoice_status_next_attempt_at_idx`(`status`, `next_attempt_at`),
  INDEX `tbl_fbr_invoice_order_id_idx`(`order_id`),
  PRIMARY KEY (`fbr_invoice_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tbl_fbr_setting` ADD CONSTRAINT `tbl_fbr_setting_shop_id_fkey` FOREIGN KEY (`shop_id`) REFERENCES `tbl_shop`(`shop_id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `tbl_fbr_invoice` ADD CONSTRAINT `tbl_fbr_invoice_shop_id_fkey` FOREIGN KEY (`shop_id`) REFERENCES `tbl_shop`(`shop_id`) ON DELETE RESTRICT ON UPDATE CASCADE;
