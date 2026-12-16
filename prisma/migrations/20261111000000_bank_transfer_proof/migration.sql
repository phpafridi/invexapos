-- Manual bank / wallet transfers: platform-managed accounts + screenshot proof on payments.
CREATE TABLE `tbl_payment_account` (
  `payment_account_id` INTEGER NOT NULL AUTO_INCREMENT,
  `kind` VARCHAR(20) NOT NULL,
  `provider` VARCHAR(100) NOT NULL,
  `account_title` VARCHAR(150) NOT NULL,
  `account_number` VARCHAR(60) NOT NULL,
  `iban` VARCHAR(40) NULL,
  `branch` VARCHAR(150) NULL,
  `instructions` VARCHAR(500) NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `sort_order` INTEGER NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  PRIMARY KEY (`payment_account_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tbl_payment`
  ADD COLUMN `proof_file` VARCHAR(200) NULL,
  ADD COLUMN `proof_uploaded_at` TIMESTAMP(0) NULL,
  ADD COLUMN `payment_account_id` INTEGER NULL,
  ADD COLUMN `reject_reason` VARCHAR(500) NULL;
