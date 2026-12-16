-- Where customers can send money (Easypaisa / JazzCash / bank account / Raast) — shown to riders and on WhatsApp.
ALTER TABLE `tbl_business_profile` ADD COLUMN `pay_accounts` TEXT NULL;

-- Ingredients are kept in grams / ml: their buying price needs more decimals (Rs 115 per kg = Rs 0.115 per gram).
ALTER TABLE `tbl_product_price` MODIFY `buying_price` DECIMAL(12, 4) NOT NULL;
