-- Riders, customer location for deliveries, rider cash.
ALTER TABLE `tbl_rest_ticket`
  ADD COLUMN `rider_user_id` VARCHAR(191) NULL,
  ADD COLUMN `delivery_lat` DECIMAL(10,7) NULL,
  ADD COLUMN `delivery_lng` DECIMAL(10,7) NULL,
  ADD COLUMN `location_token` VARCHAR(40) NULL,
  ADD COLUMN `location_at` TIMESTAMP(0) NULL,
  ADD COLUMN `picked_at` TIMESTAMP(0) NULL,
  ADD COLUMN `delivered_at` TIMESTAMP(0) NULL,
  ADD COLUMN `cash_collected` DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN `cash_settled` BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX `tbl_rest_ticket_location_token_key` ON `tbl_rest_ticket`(`location_token`);
CREATE INDEX `tbl_rest_ticket_rider_user_id_idx` ON `tbl_rest_ticket`(`rider_user_id`);
