-- Expenses, staff salaries and profit & loss for every business type; bakery (baking batches, wastage, cake orders);
-- kitchen / bakery choose whether ingredients are stock or simply expenses.
ALTER TABLE `tbl_shop` ADD COLUMN `ingredient_stock` BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE `tbl_product` ADD COLUMN `made_here` BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE `tbl_staff` (
  `staff_id` INT NOT NULL AUTO_INCREMENT,
  `shop_id` INT NOT NULL,
  `name` VARCHAR(100) NOT NULL,
  `phone` VARCHAR(30) NOT NULL DEFAULT '',
  `job` VARCHAR(60) NOT NULL DEFAULT '',
  `user_id` VARCHAR(191) NULL,
  `monthly_salary` DECIMAL(12, 2) NOT NULL DEFAULT 0,
  `joined_on` DATE NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  INDEX `tbl_staff_shop_id_idx`(`shop_id`),
  PRIMARY KEY (`staff_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_salary_entry` (
  `entry_id` INT NOT NULL AUTO_INCREMENT,
  `shop_id` INT NOT NULL,
  `staff_id` INT NOT NULL,
  `month` VARCHAR(7) NOT NULL,
  `kind` VARCHAR(12) NOT NULL,
  `amount` DECIMAL(12, 2) NOT NULL,
  `method` VARCHAR(20) NOT NULL DEFAULT 'cash',
  `paid_on` DATE NOT NULL,
  `note` VARCHAR(200) NOT NULL DEFAULT '',
  `expense_id` INT NULL,
  `created_by` VARCHAR(100) NOT NULL DEFAULT '',
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  INDEX `tbl_salary_entry_shop_id_month_idx`(`shop_id`, `month`),
  INDEX `tbl_salary_entry_staff_id_idx`(`staff_id`),
  PRIMARY KEY (`entry_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_bake_batch` (
  `batch_id` INT NOT NULL AUTO_INCREMENT,
  `shop_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `kind` VARCHAR(8) NOT NULL DEFAULT 'made',
  `qty` DECIMAL(12, 2) NOT NULL,
  `unit_cost` DECIMAL(12, 2) NOT NULL DEFAULT 0,
  `made_on` DATE NOT NULL,
  `reason` VARCHAR(120) NOT NULL DEFAULT '',
  `created_by` VARCHAR(100) NOT NULL DEFAULT '',
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  INDEX `tbl_bake_batch_shop_id_made_on_idx`(`shop_id`, `made_on`),
  PRIMARY KEY (`batch_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_cake_order` (
  `cake_id` INT NOT NULL AUTO_INCREMENT,
  `shop_id` INT NOT NULL,
  `order_no` INT NOT NULL,
  `customer_name` VARCHAR(120) NOT NULL,
  `customer_phone` VARCHAR(30) NOT NULL DEFAULT '',
  `product_id` INT NULL,
  `item` VARCHAR(160) NOT NULL,
  `weight_kg` DECIMAL(8, 2) NOT NULL DEFAULT 0,
  `qty` DECIMAL(10, 2) NOT NULL DEFAULT 1,
  `flavour` VARCHAR(80) NOT NULL DEFAULT '',
  `message` VARCHAR(120) NOT NULL DEFAULT '',
  `design` VARCHAR(300) NOT NULL DEFAULT '',
  `due_at` DATETIME(0) NOT NULL,
  `delivery` BOOLEAN NOT NULL DEFAULT false,
  `address` VARCHAR(300) NOT NULL DEFAULT '',
  `total` DECIMAL(12, 2) NOT NULL,
  `advance` DECIMAL(12, 2) NOT NULL DEFAULT 0,
  `advance_method` VARCHAR(20) NOT NULL DEFAULT 'cash',
  `status` VARCHAR(12) NOT NULL DEFAULT 'booked',
  `sale_order_id` INT NULL,
  `cancel_reason` VARCHAR(200) NOT NULL DEFAULT '',
  `created_by` VARCHAR(100) NOT NULL DEFAULT '',
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP(0),
  `delivered_at` TIMESTAMP(0) NULL,
  INDEX `tbl_cake_order_shop_id_status_idx`(`shop_id`, `status`),
  INDEX `tbl_cake_order_shop_id_due_at_idx`(`shop_id`, `due_at`),
  PRIMARY KEY (`cake_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
