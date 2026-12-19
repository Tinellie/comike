UPDATE IGNORE user_plan_items upi
JOIN user_plans up ON up.id = upi.plan_id
JOIN (
	SELECT user_id, event_id, MIN(id) AS keep_id
	FROM user_plans
	GROUP BY user_id, event_id
) k ON k.user_id = up.user_id AND k.event_id = up.event_id
SET upi.plan_id = k.keep_id
WHERE up.id <> k.keep_id;
--> statement-breakpoint
DELETE up FROM user_plans up
JOIN (
	SELECT user_id, event_id, MIN(id) AS keep_id
	FROM user_plans
	GROUP BY user_id, event_id
) k ON k.user_id = up.user_id AND k.event_id = up.event_id
WHERE up.id <> k.keep_id;
--> statement-breakpoint
ALTER TABLE `user_plans` ADD CONSTRAINT `user_plans_user_event_idx` UNIQUE(`user_id`, `event_id`);
--> statement-breakpoint
ALTER TABLE `user_plans` DROP INDEX `user_plans_user_event_day_idx`, DROP COLUMN `weekday`;
