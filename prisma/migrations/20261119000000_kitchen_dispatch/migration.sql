-- Kitchen display (start / item done / served), delivery dispatch (returned deliveries), rider duty & live location.
ALTER TABLE `tbl_rest_kot`
  ADD COLUMN `started_at` TIMESTAMP(0) NULL,
  ADD COLUMN `served_at` TIMESTAMP(0) NULL;
ALTER TABLE `tbl_rest_ticket_item`
  ADD COLUMN `done_at` TIMESTAMP(0) NULL;
ALTER TABLE `tbl_rest_ticket`
  ADD COLUMN `delivery_issue` VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE `tbl_rest_setting`
  ADD COLUMN `kds_warn_min` INT NOT NULL DEFAULT 10,
  ADD COLUMN `kds_late_min` INT NOT NULL DEFAULT 20,
  ADD COLUMN `delivery_late_min` INT NOT NULL DEFAULT 45;
CREATE TABLE `tbl_rest_rider` (
  `rider_id` INT NOT NULL AUTO_INCREMENT,
  `shop_id` INT NOT NULL,
  `user_id` VARCHAR(191) NOT NULL,
  `on_duty` BOOLEAN NOT NULL DEFAULT false,
  `lat` DECIMAL(10,7) NULL,
  `lng` DECIMAL(10,7) NULL,
  `seen_at` TIMESTAMP(0) NULL,
  `duty_at` TIMESTAMP(0) NULL,
  UNIQUE INDEX `tbl_rest_rider_shop_id_user_id_key`(`shop_id`, `user_id`),
  PRIMARY KEY (`rider_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
