-- Refunds valued at what the customer actually paid, and partial refunds no longer void the whole sale.
ALTER TABLE `tbl_order`  ADD COLUMN `refunded_total` DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE `tbl_return` ADD COLUMN `refund_amount`  DECIMAL(10,2) NOT NULL DEFAULT 0;

-- Backfill: value each past refund at the paid share of its items (discounts spread across the sale).
UPDATE `tbl_return` r
JOIN `tbl_order` o ON o.order_id = r.order_id
SET r.refund_amount = LEAST(o.grand_total, ROUND(
      COALESCE((SELECT SUM(i.sub_total) FROM `tbl_return_item` i WHERE i.return_id = r.return_id AND i.item_type = 'returned'), 0)
      * (CASE WHEN o.sub_total > 0 THEN o.grand_total / o.sub_total ELSE 1 END), 2))
WHERE r.return_type = 'payment';

UPDATE `tbl_order` o
SET o.refunded_total = LEAST(o.grand_total,
      (SELECT COALESCE(SUM(r.refund_amount), 0) FROM `tbl_return` r WHERE r.order_id = o.order_id AND r.return_type = 'payment'));

-- Partly refunded sales were wrongly marked "returned" (status 3) and vanished from reports — put them back.
UPDATE `tbl_order` SET order_status = 2 WHERE order_status = 3 AND refunded_total > 0 AND refunded_total < grand_total - 0.01;
