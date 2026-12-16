-- How a delivery was paid at the door when not in cash: provider, transaction ID and amount (for checking).
ALTER TABLE `tbl_rest_ticket`
  ADD COLUMN `door_method` VARCHAR(20) NOT NULL DEFAULT '',
  ADD COLUMN `door_ref` VARCHAR(80) NOT NULL DEFAULT '',
  ADD COLUMN `door_amount` DECIMAL(10, 2) NOT NULL DEFAULT 0;
