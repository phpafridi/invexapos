-- Per-customer public API keys (hash only).
CREATE TABLE `tbl_api_key` (
  `key_id` INT NOT NULL AUTO_INCREMENT,
  `tenant_id` INT NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `key_prefix` VARCHAR(16) NOT NULL,
  `key_hash` VARCHAR(64) NOT NULL,
  `scopes` VARCHAR(200) NOT NULL DEFAULT 'tailor:read',
  `created_by` VARCHAR(150) NULL,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `last_used_at` TIMESTAMP(0) NULL,
  `revoked_at` TIMESTAMP(0) NULL,
  UNIQUE INDEX `tbl_api_key_key_hash_key`(`key_hash`),
  INDEX `tbl_api_key_tenant_id_idx`(`tenant_id`),
  PRIMARY KEY (`key_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
