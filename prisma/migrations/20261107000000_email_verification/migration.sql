-- Signup email verification. Existing customers count as verified.
ALTER TABLE `tbl_tenant` ADD COLUMN `email_verified_at` TIMESTAMP(0) NULL;
UPDATE `tbl_tenant` SET `email_verified_at` = `created_at`;
