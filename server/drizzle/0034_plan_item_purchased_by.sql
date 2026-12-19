ALTER TABLE `user_plan_items` ADD COLUMN `purchased_by` int NULL AFTER `purchased`;
--> statement-breakpoint
ALTER TABLE `user_plan_items` ADD CONSTRAINT `user_plan_items_purchased_by_users_internal_id_fk` FOREIGN KEY (`purchased_by`) REFERENCES `users`(`internal_id`) ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
UPDATE `user_plan_items` upi
JOIN `user_plans` up ON up.id = upi.plan_id
SET upi.purchased_by = up.user_id
WHERE upi.purchased = true AND upi.purchased_by IS NULL;
