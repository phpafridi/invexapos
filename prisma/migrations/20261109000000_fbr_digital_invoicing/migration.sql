-- FBR Digital Invoicing (DI API, PRAL spec v1.12) becomes the default protocol; the older IMS/POS format stays selectable.
ALTER TABLE `tbl_fbr_setting`
  ADD COLUMN `protocol` VARCHAR(8) NOT NULL DEFAULT 'di',
  ADD COLUMN `seller_province` VARCHAR(60) NULL,
  ADD COLUMN `seller_address` VARCHAR(250) NULL,
  ADD COLUMN `scenario_id` VARCHAR(10) NOT NULL DEFAULT 'SN002',
  ADD COLUMN `sale_type` VARCHAR(120) NOT NULL DEFAULT 'Goods at standard rate (default)',
  ADD COLUMN `default_uom` VARCHAR(80) NOT NULL DEFAULT 'Numbers, pieces, units';
