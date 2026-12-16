-- Restaurant module (optional per customer) + expenses.
ALTER TABLE `tbl_tenant` ADD COLUMN `restaurant_enabled` BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE `tbl_rest_area` (
  `area_id` INT NOT NULL AUTO_INCREMENT, `shop_id` INT NOT NULL, `name` VARCHAR(60) NOT NULL, `sort` INT NOT NULL DEFAULT 0,
  INDEX `tbl_rest_area_shop_id_idx`(`shop_id`), PRIMARY KEY (`area_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_rest_table` (
  `table_id` INT NOT NULL AUTO_INCREMENT, `shop_id` INT NOT NULL, `area_id` INT NULL, `name` VARCHAR(30) NOT NULL,
  `seats` INT NOT NULL DEFAULT 4, `sort` INT NOT NULL DEFAULT 0, `active` BOOLEAN NOT NULL DEFAULT true,
  INDEX `tbl_rest_table_shop_id_idx`(`shop_id`), PRIMARY KEY (`table_id`),
  CONSTRAINT `tbl_rest_table_area_id_fkey` FOREIGN KEY (`area_id`) REFERENCES `tbl_rest_area`(`area_id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_rest_ticket` (
  `ticket_id` INT NOT NULL AUTO_INCREMENT, `shop_id` INT NOT NULL, `ticket_no` INT NOT NULL,
  `order_type` VARCHAR(12) NOT NULL DEFAULT 'dine_in', `table_id` INT NULL, `guests` INT NOT NULL DEFAULT 0,
  `waiter` VARCHAR(100) NOT NULL DEFAULT '', `customer_name` VARCHAR(120) NOT NULL DEFAULT '', `customer_phone` VARCHAR(30) NOT NULL DEFAULT '',
  `delivery_address` VARCHAR(300) NOT NULL DEFAULT '', `rider` VARCHAR(100) NOT NULL DEFAULT '', `delivery_charge` DECIMAL(10,2) NOT NULL DEFAULT 0,
  `status` VARCHAR(10) NOT NULL DEFAULT 'open', `delivery_status` VARCHAR(15) NOT NULL DEFAULT '', `note` VARCHAR(300) NOT NULL DEFAULT '',
  `order_id` INT NULL, `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP, `updated_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX `tbl_rest_ticket_shop_id_status_idx`(`shop_id`, `status`), PRIMARY KEY (`ticket_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_rest_ticket_item` (
  `item_id` INT NOT NULL AUTO_INCREMENT, `ticket_id` INT NOT NULL, `product_id` INT NOT NULL, `product_name` VARCHAR(128) NOT NULL,
  `qty` DECIMAL(10,1) NOT NULL, `price` DECIMAL(10,2) NOT NULL, `note` VARCHAR(200) NOT NULL DEFAULT '', `kot_id` INT NULL, `void` BOOLEAN NOT NULL DEFAULT false,
  INDEX `tbl_rest_ticket_item_ticket_id_idx`(`ticket_id`), PRIMARY KEY (`item_id`),
  CONSTRAINT `tbl_rest_ticket_item_ticket_id_fkey` FOREIGN KEY (`ticket_id`) REFERENCES `tbl_rest_ticket`(`ticket_id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_rest_kot` (
  `kot_id` INT NOT NULL AUTO_INCREMENT, `ticket_id` INT NOT NULL, `kot_no` INT NOT NULL, `created_by` VARCHAR(100) NOT NULL DEFAULT '',
  `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `tbl_rest_kot_ticket_id_idx`(`ticket_id`), PRIMARY KEY (`kot_id`),
  CONSTRAINT `tbl_rest_kot_ticket_id_fkey` FOREIGN KEY (`ticket_id`) REFERENCES `tbl_rest_ticket`(`ticket_id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_recipe` (
  `recipe_id` INT NOT NULL AUTO_INCREMENT, `dish_id` INT NOT NULL, `ingredient_id` INT NOT NULL, `qty` DECIMAL(12,3) NOT NULL, `tenant_id` INT NULL,
  UNIQUE INDEX `tbl_recipe_dish_id_ingredient_id_key`(`dish_id`, `ingredient_id`), INDEX `tbl_recipe_tenant_id_idx`(`tenant_id`), PRIMARY KEY (`recipe_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `tbl_expense` (
  `expense_id` INT NOT NULL AUTO_INCREMENT, `shop_id` INT NOT NULL, `expense_date` DATE NOT NULL, `category` VARCHAR(60) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL, `method` VARCHAR(20) NOT NULL DEFAULT 'cash', `note` VARCHAR(300) NOT NULL DEFAULT '',
  `created_by` VARCHAR(100) NOT NULL DEFAULT '', `created_at` TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX `tbl_expense_shop_id_expense_date_idx`(`shop_id`, `expense_date`), PRIMARY KEY (`expense_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
