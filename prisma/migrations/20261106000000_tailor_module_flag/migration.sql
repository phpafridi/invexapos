-- Per-customer switch for the Tailor module. Customers that exist today keep it ON; new customers start OFF.
ALTER TABLE `tbl_tenant` ADD COLUMN `tailor_enabled` BOOLEAN NOT NULL DEFAULT false;
UPDATE `tbl_tenant` SET `tailor_enabled` = true;
