-- SaaS multi-tenancy + subscription billing.
-- SAFE FOR EXISTING DATA: everything that exists today is moved into ONE tenant
-- ("default", status active, auto_block off) so nothing is locked out by this migration.
-- BACK UP THE DATABASE FIRST.

-- ---------------------------------------------------------------- billing tables
CREATE TABLE `tbl_plan` (
  `plan_id` INT NOT NULL AUTO_INCREMENT,
  `plan_code` VARCHAR(40) NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `description` VARCHAR(255) NULL,
  `price_monthly` DECIMAL(12,2) NOT NULL,
  `price_semiannual` DECIMAL(12,2) NOT NULL,
  `price_yearly` DECIMAL(12,2) NOT NULL,
  `max_shops` INT NOT NULL DEFAULT 1,
  `max_users` INT NOT NULL DEFAULT 5,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  UNIQUE INDEX `tbl_plan_plan_code_key`(`plan_code`),
  PRIMARY KEY (`plan_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_tenant` (
  `tenant_id` INT NOT NULL AUTO_INCREMENT,
  `tenant_code` VARCHAR(40) NOT NULL,
  `business_name` VARCHAR(150) NOT NULL,
  `owner_name` VARCHAR(100) NULL,
  `owner_email` VARCHAR(150) NOT NULL,
  `owner_phone` VARCHAR(40) NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'trial',
  `plan_id` INT NULL,
  `billing_cycle` VARCHAR(20) NOT NULL DEFAULT 'monthly',
  `trial_ends_at` TIMESTAMP(0) NULL,
  `current_period_start` TIMESTAMP(0) NULL,
  `current_period_end` TIMESTAMP(0) NULL,
  `grace_days` INT NOT NULL DEFAULT 3,
  `auto_block` BOOLEAN NOT NULL DEFAULT true,
  `suspended_at` TIMESTAMP(0) NULL,
  `suspend_reason` VARCHAR(255) NULL,
  `admin_notes` TEXT NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  UNIQUE INDEX `tbl_tenant_tenant_code_key`(`tenant_code`),
  INDEX `tbl_tenant_status_current_period_end_idx`(`status`, `current_period_end`),
  INDEX `tbl_tenant_plan_id_idx`(`plan_id`),
  PRIMARY KEY (`tenant_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_payment` (
  `payment_id` INT NOT NULL AUTO_INCREMENT,
  `reference` VARCHAR(60) NOT NULL,
  `tenant_id` INT NOT NULL,
  `plan_id` INT NULL,
  `billing_cycle` VARCHAR(20) NOT NULL,
  `months` INT NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `currency` VARCHAR(5) NOT NULL DEFAULT 'PKR',
  `gateway` VARCHAR(30) NOT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'pending',
  `gateway_txn_id` VARCHAR(120) NULL,
  `gateway_payload` JSON NULL,
  `proof_note` VARCHAR(500) NULL,
  `created_by` VARCHAR(150) NULL,
  `confirmed_by` VARCHAR(150) NULL,
  `paid_at` TIMESTAMP(0) NULL,
  `period_start` TIMESTAMP(0) NULL,
  `period_end` TIMESTAMP(0) NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  UNIQUE INDEX `tbl_payment_reference_key`(`reference`),
  UNIQUE INDEX `tbl_payment_gateway_gateway_txn_id_key`(`gateway`, `gateway_txn_id`),
  INDEX `tbl_payment_tenant_id_status_idx`(`tenant_id`, `status`),
  PRIMARY KEY (`payment_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_subscription_event` (
  `event_id` INT NOT NULL AUTO_INCREMENT,
  `tenant_id` INT NOT NULL,
  `type` VARCHAR(40) NOT NULL,
  `message` VARCHAR(500) NOT NULL,
  `actor` VARCHAR(150) NOT NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  INDEX `tbl_subscription_event_tenant_id_created_at_idx`(`tenant_id`, `created_at`),
  PRIMARY KEY (`event_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `tbl_tenant` ADD CONSTRAINT `tbl_tenant_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `tbl_plan`(`plan_id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `tbl_payment` ADD CONSTRAINT `tbl_payment_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tbl_tenant`(`tenant_id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `tbl_payment` ADD CONSTRAINT `tbl_payment_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `tbl_plan`(`plan_id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `tbl_subscription_event` ADD CONSTRAINT `tbl_subscription_event_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tbl_tenant`(`tenant_id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- default plans (edit prices in /platform/plans)
INSERT INTO `tbl_plan` (`plan_code`,`name`,`description`,`price_monthly`,`price_semiannual`,`price_yearly`,`max_shops`,`max_users`,`sort_order`) VALUES
 ('starter','Starter','One shop, up to 3 staff',3000,16200,30000,1,3,1),
 ('business','Business','Up to 3 shops, 10 staff',7000,37800,70000,3,10,2),
 ('pro','Pro','Unlimited shops and staff',15000,81000,150000,0,0,3);

-- ---------------------------------------------------------------- tenant_id columns
ALTER TABLE `tbl_shop` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_shop_tenant_id_idx`(`tenant_id`);
ALTER TABLE `user` ADD COLUMN `is_platform_admin` BOOLEAN NOT NULL DEFAULT false, ADD COLUMN `tenant_id` INT NULL, ADD INDEX `user_tenant_id_idx`(`tenant_id`);

ALTER TABLE `tbl_measurement_unit` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_measurement_unit_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_category` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_category_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_subcategory` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_subcategory_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_customer` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_customer_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_product` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_product_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_supplier` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_supplier_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_tax` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_tax_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_theme_setting` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_theme_setting_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_sync_setting` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_sync_setting_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_notification_config` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_notification_config_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_tailor_style_option` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_tailor_style_option_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_attribute` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_attribute_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_attribute_set` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_attribute_set_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_tag` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_tag_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_campaign` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_campaign_tenant_id_idx`(`tenant_id`);
ALTER TABLE `tbl_localization` ADD COLUMN `tenant_id` INT NULL, ADD INDEX `tbl_localization_tenant_id_idx`(`tenant_id`);

-- ---------------------------------------------------------------- existing data -> one tenant
INSERT INTO `tbl_tenant` (`tenant_code`,`business_name`,`owner_name`,`owner_email`,`status`,`billing_cycle`,`auto_block`,`current_period_start`,`admin_notes`)
SELECT 'default',
       COALESCE((SELECT `company_name` FROM `tbl_business_profile` ORDER BY `business_profile_id` LIMIT 1), 'Default business'),
       NULL,
       COALESCE((SELECT `email` FROM `user` WHERE `is_super_admin` = true ORDER BY `id` LIMIT 1), 'owner@example.com'),
       'active','yearly', false, CURRENT_TIMESTAMP(0),
       'Created by the SaaS migration from pre-existing data. auto_block is off; set a plan and turn it on if you want to bill this account.';

SET @tid = (SELECT `tenant_id` FROM `tbl_tenant` WHERE `tenant_code` = 'default');
UPDATE `tbl_shop` SET `tenant_id` = @tid;
UPDATE `user` SET `tenant_id` = @tid;

UPDATE `tbl_measurement_unit` SET `tenant_id` = @tid;
UPDATE `tbl_category` SET `tenant_id` = @tid;
UPDATE `tbl_subcategory` SET `tenant_id` = @tid;
UPDATE `tbl_customer` SET `tenant_id` = @tid;
UPDATE `tbl_product` SET `tenant_id` = @tid;
UPDATE `tbl_supplier` SET `tenant_id` = @tid;
UPDATE `tbl_tax` SET `tenant_id` = @tid;
UPDATE `tbl_theme_setting` SET `tenant_id` = @tid;
UPDATE `tbl_sync_setting` SET `tenant_id` = @tid;
UPDATE `tbl_notification_config` SET `tenant_id` = @tid;
UPDATE `tbl_tailor_style_option` SET `tenant_id` = @tid;
UPDATE `tbl_attribute` SET `tenant_id` = @tid;
UPDATE `tbl_attribute_set` SET `tenant_id` = @tid;
UPDATE `tbl_tag` SET `tenant_id` = @tid;
UPDATE `tbl_campaign` SET `tenant_id` = @tid;
UPDATE `tbl_localization` SET `tenant_id` = @tid;

INSERT INTO `tbl_subscription_event` (`tenant_id`,`type`,`message`,`actor`) VALUES (@tid,'created','Existing installation migrated into the first tenant','system:migration');

ALTER TABLE `tbl_shop` ADD CONSTRAINT `tbl_shop_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tbl_tenant`(`tenant_id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `user` ADD CONSTRAINT `user_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tbl_tenant`(`tenant_id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------- uniqueness becomes per-tenant
-- (each swap creates the new composite key BEFORE dropping the old one, so a failure never leaves a gap)
ALTER TABLE `tbl_theme_setting` ADD UNIQUE INDEX `tbl_theme_setting_tenant_id_setting_key_key`(`tenant_id`,`setting_key`);
ALTER TABLE `tbl_theme_setting` DROP INDEX `tbl_theme_setting_setting_key_key`;

ALTER TABLE `tbl_sync_setting` ADD UNIQUE INDEX `tbl_sync_setting_tenant_id_data_type_key`(`tenant_id`,`data_type`);
ALTER TABLE `tbl_sync_setting` DROP INDEX `tbl_sync_setting_data_type_key`;

ALTER TABLE `tbl_tailor_style_option` ADD UNIQUE INDEX `tbl_tailor_style_option_tenant_id_option_group_option_value_key`(`tenant_id`,`option_group`,`option_value`);
ALTER TABLE `tbl_tailor_style_option` DROP INDEX `tbl_tailor_style_option_option_group_option_value_key`;

ALTER TABLE `tbl_customer` ADD UNIQUE INDEX `tbl_customer_tenant_id_customer_code_key`(`tenant_id`,`customer_code`);
ALTER TABLE `tbl_customer` DROP INDEX `tbl_customer_customer_code_key`;

ALTER TABLE `tbl_stock_transfer` ADD UNIQUE INDEX `tbl_stock_transfer_from_shop_id_transfer_number_key`(`from_shop_id`,`transfer_number`);
ALTER TABLE `tbl_stock_transfer` DROP INDEX `tbl_stock_transfer_transfer_number_key`;

-- ---------------------------------------------------------------- new-customer templates
-- Rows with tenant_id = NULL belong to no customer: they are the starter settings copied into
-- every new account at signup (edit them in the database to change what new customers start with).
INSERT INTO `tbl_theme_setting` (`setting_key`,`setting_value`,`category`,`label`,`updated_at`,`tenant_id`)
  SELECT `setting_key`,`setting_value`,`category`,`label`,`updated_at`,NULL FROM `tbl_theme_setting` WHERE `tenant_id` = @tid;
INSERT INTO `tbl_sync_setting` (`data_type`,`label`,`is_synced`,`updated_at`,`tenant_id`)
  SELECT `data_type`,`label`,`is_synced`,`updated_at`,NULL FROM `tbl_sync_setting` WHERE `tenant_id` = @tid;
INSERT INTO `tbl_tailor_style_option` (`option_group`,`option_value`,`option_label`,`sort_order`,`is_active`,`tenant_id`)
  SELECT `option_group`,`option_value`,`option_label`,`sort_order`,`is_active`,NULL FROM `tbl_tailor_style_option` WHERE `tenant_id` = @tid;
INSERT INTO `tbl_measurement_unit` (`shop_id`,`unit_code`,`unit_label`,`is_packet_based`,`sort_order`,`is_active`,`updated_at`,`tenant_id`)
  SELECT NULL,`unit_code`,`unit_label`,`is_packet_based`,`sort_order`,`is_active`,`updated_at`,NULL FROM `tbl_measurement_unit` WHERE `tenant_id` = @tid AND `shop_id` IS NULL;
