-- Two-step login (TOTP), log-out-everywhere, password reset links.
ALTER TABLE `user`
  ADD COLUMN `two_factor_enabled` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `two_factor_secret` VARCHAR(255) NULL,
  ADD COLUMN `two_factor_backup` TEXT NULL,
  ADD COLUMN `session_version` INT NOT NULL DEFAULT 0,
  ADD COLUMN `password_changed_at` TIMESTAMP(0) NULL;

CREATE TABLE `tbl_password_reset` (
  `token_hash` VARCHAR(64) NOT NULL, `user_id` VARCHAR(191) NOT NULL, `expires_at` TIMESTAMP(0) NOT NULL,
  `used_at` TIMESTAMP(0) NULL, `ip_address` VARCHAR(64) NOT NULL DEFAULT '', `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `tbl_password_reset_user_id_idx`(`user_id`), PRIMARY KEY (`token_hash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
