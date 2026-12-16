-- Exchange discount: money taken off the replacement goods when a customer exchanges.
ALTER TABLE `tbl_return` ADD COLUMN `exchange_discount` DECIMAL(10,2) NOT NULL DEFAULT 0;
