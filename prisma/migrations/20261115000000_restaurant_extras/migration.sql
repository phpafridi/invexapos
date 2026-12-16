-- Restaurant: service charge, kitchen "ready", per-shop restaurant settings.
ALTER TABLE `tbl_rest_ticket` ADD COLUMN `service_pct` DECIMAL(5,2) NOT NULL DEFAULT 0;
ALTER TABLE `tbl_rest_kot` ADD COLUMN `ready_at` TIMESTAMP(0) NULL;
CREATE TABLE `tbl_rest_setting` (
  `setting_id` INT NOT NULL AUTO_INCREMENT, `shop_id` INT NOT NULL, `service_pct` DECIMAL(5,2) NOT NULL DEFAULT 0,
  `service_takeaway` BOOLEAN NOT NULL DEFAULT false, `delivery_charge` DECIMAL(10,2) NOT NULL DEFAULT 0,
  UNIQUE INDEX `tbl_rest_setting_shop_id_key`(`shop_id`), PRIMARY KEY (`setting_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
