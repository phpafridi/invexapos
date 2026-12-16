-- Exchange difference settled in money: + customer paid extra, - refunded to the customer.
ALTER TABLE `tbl_return` ADD COLUMN `exchange_balance` DECIMAL(10,2) NOT NULL DEFAULT 0;
