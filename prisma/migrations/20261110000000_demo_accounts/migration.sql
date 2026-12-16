-- Self-signup demo accounts (1 day by default, sample data + guide).
ALTER TABLE `tbl_tenant` ADD COLUMN `is_demo` BOOLEAN NOT NULL DEFAULT false, ADD COLUMN `demo_seed` TEXT NULL;
