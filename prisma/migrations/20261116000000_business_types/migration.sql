-- Business types per shop, electronics serial numbers & warranty, platform settings (instead of .env).
ALTER TABLE `tbl_shop`   ADD COLUMN `business_type` VARCHAR(20) NOT NULL DEFAULT 'general';
ALTER TABLE `tbl_tenant` ADD COLUMN `business_type` VARCHAR(20) NOT NULL DEFAULT 'general';
ALTER TABLE `tbl_product` ADD COLUMN `warranty_months` INT NOT NULL DEFAULT 0;
ALTER TABLE `tbl_order_details` ADD COLUMN `serial_no` VARCHAR(300) NULL, ADD COLUMN `warranty_until` DATE NULL;
CREATE INDEX `tbl_order_details_serial_no_idx` ON `tbl_order_details`(`serial_no`(40));

-- Existing restaurant / tailor accounts get the matching type.
UPDATE `tbl_tenant` SET business_type = 'restaurant' WHERE restaurant_enabled = 1;
UPDATE `tbl_tenant` SET business_type = 'tailor' WHERE tailor_enabled = 1 AND business_type = 'general';
UPDATE `tbl_shop` s JOIN `tbl_tenant` t ON t.tenant_id = s.tenant_id SET s.business_type = t.business_type;

CREATE TABLE `tbl_platform_setting` (
  `setting_key` VARCHAR(64) NOT NULL, `value` TEXT NOT NULL, `secret` BOOLEAN NOT NULL DEFAULT false,
  `updated_by` VARCHAR(191) NOT NULL DEFAULT '', `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`setting_key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
