-- Sale paid by Easypaisa / Bank: which of the shop's accounts (Settings → Shop Details) it went to, and a payment
-- note. Shown on the order / invoice screen only — never printed on receipts or invoices.
ALTER TABLE `tbl_order`
  ADD COLUMN `pay_account_label` VARCHAR(200) NOT NULL DEFAULT '',
  ADD COLUMN `pay_note` VARCHAR(500) NOT NULL DEFAULT '';
