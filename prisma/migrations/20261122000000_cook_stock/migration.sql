-- Restaurant: ingredients leave stock when the dish goes to the kitchen (not when the bill is paid).
ALTER TABLE `tbl_rest_ticket_item` ADD COLUMN `stock_used` BOOLEAN NOT NULL DEFAULT false;
