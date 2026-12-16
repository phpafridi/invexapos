-- Instalment (qist) sales module. Off for every customer until the platform owner switches it on.
ALTER TABLE `tbl_tenant` ADD COLUMN `instalments_enabled` BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE `tbl_instalment_plan` (
  `plan_id` INTEGER NOT NULL AUTO_INCREMENT,
  `shop_id` INTEGER NOT NULL,
  `plan_no` VARCHAR(40) NOT NULL,
  `order_id` INTEGER NULL,
  `customer_id` INTEGER NULL,
  `buyer_name` VARCHAR(120) NOT NULL,
  `buyer_phone` VARCHAR(30) NOT NULL,
  `buyer_cnic` VARCHAR(20) NULL,
  `buyer_email` VARCHAR(120) NULL,
  `buyer_address` VARCHAR(300) NULL,
  `guarantor_name` VARCHAR(120) NULL,
  `guarantor_phone` VARCHAR(30) NULL,
  `guarantor_cnic` VARCHAR(20) NULL,
  `guarantor_address` VARCHAR(300) NULL,
  `item_summary` VARCHAR(500) NOT NULL,
  `cash_price` DECIMAL(12,2) NOT NULL,
  `down_payment` DECIMAL(12,2) NOT NULL,
  `markup_type` VARCHAR(10) NOT NULL DEFAULT 'percent',
  `markup_value` DECIMAL(12,2) NOT NULL,
  `markup_amount` DECIMAL(12,2) NOT NULL,
  `total_payable` DECIMAL(12,2) NOT NULL,
  `instalment_count` INTEGER NOT NULL,
  `frequency` VARCHAR(10) NOT NULL,
  `first_due_date` DATE NOT NULL,
  `late_fee_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `late_fee_after_days` INTEGER NOT NULL DEFAULT 3,
  `status` VARCHAR(12) NOT NULL DEFAULT 'active',
  `notes` TEXT NULL,
  `created_by` VARCHAR(120) NOT NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  UNIQUE INDEX `tbl_instalment_plan_shop_id_plan_no_key`(`shop_id`, `plan_no`),
  INDEX `tbl_instalment_plan_shop_id_status_idx`(`shop_id`, `status`),
  PRIMARY KEY (`plan_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_instalment` (
  `instalment_id` INTEGER NOT NULL AUTO_INCREMENT,
  `plan_id` INTEGER NOT NULL,
  `seq` INTEGER NOT NULL,
  `due_date` DATE NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `late_fee` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `paid_amount` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `status` VARCHAR(10) NOT NULL DEFAULT 'due',
  `paid_at` TIMESTAMP(0) NULL,
  `last_reminder` VARCHAR(40) NULL,
  `last_reminder_at` TIMESTAMP(0) NULL,
  UNIQUE INDEX `tbl_instalment_plan_id_seq_key`(`plan_id`, `seq`),
  INDEX `tbl_instalment_due_date_status_idx`(`due_date`, `status`),
  PRIMARY KEY (`instalment_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_instalment_payment` (
  `payment_id` INTEGER NOT NULL AUTO_INCREMENT,
  `plan_id` INTEGER NOT NULL,
  `receipt_no` VARCHAR(40) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `method` VARCHAR(20) NOT NULL,
  `note` VARCHAR(300) NULL,
  `received_by` VARCHAR(120) NOT NULL,
  `received_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  INDEX `tbl_instalment_payment_plan_id_idx`(`plan_id`),
  PRIMARY KEY (`payment_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_instalment_setting` (
  `setting_id` INTEGER NOT NULL AUTO_INCREMENT,
  `remind_days_before` INTEGER NOT NULL DEFAULT 2,
  `remind_on_due_day` BOOLEAN NOT NULL DEFAULT true,
  `overdue_every_days` INTEGER NOT NULL DEFAULT 3,
  `overdue_max` INTEGER NOT NULL DEFAULT 5,
  `email_enabled` BOOLEAN NOT NULL DEFAULT true,
  `sms_enabled` BOOLEAN NOT NULL DEFAULT false,
  `sms_url_enc` TEXT NULL,
  `sms_method` VARCHAR(6) NOT NULL DEFAULT 'GET',
  `sms_body` TEXT NULL,
  `message_due` TEXT NULL,
  `message_overdue` TEXT NULL,
  `default_markup` DECIMAL(6,2) NOT NULL DEFAULT 0,
  `default_late_fee` DECIMAL(12,2) NOT NULL DEFAULT 0,
  `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `tenant_id` INTEGER NULL,
  UNIQUE INDEX `tbl_instalment_setting_tenant_id_key`(`tenant_id`),
  PRIMARY KEY (`setting_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tbl_instalment_plan` ADD CONSTRAINT `tbl_instalment_plan_shop_id_fkey` FOREIGN KEY (`shop_id`) REFERENCES `tbl_shop`(`shop_id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `tbl_instalment` ADD CONSTRAINT `tbl_instalment_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `tbl_instalment_plan`(`plan_id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `tbl_instalment_payment` ADD CONSTRAINT `tbl_instalment_payment_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `tbl_instalment_plan`(`plan_id`) ON DELETE RESTRICT ON UPDATE CASCADE;
