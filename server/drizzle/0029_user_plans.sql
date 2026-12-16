CREATE TABLE `user_plans` (
	`id` varchar(36) NOT NULL,
	`user_id` int NOT NULL,
	`event_id` varchar(32) NOT NULL,
	`weekday` char(1) NOT NULL,
	`share_token` varchar(32) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `user_plans_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_plans_share_token_unique` UNIQUE(`share_token`),
	CONSTRAINT `user_plans_user_event_day_idx` UNIQUE(`user_id`,`event_id`,`weekday`),
	CONSTRAINT `user_plans_user_id_users_internal_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`internal_id`) ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE `user_plan_items` (
	`plan_id` varchar(36) NOT NULL,
	`booth_id` varchar(32) NOT NULL,
	`sort_order` int NOT NULL,
	`enabled` boolean NOT NULL DEFAULT true,
	`budget` int,
	`buy_new` boolean NOT NULL DEFAULT false,
	`buy_old` boolean NOT NULL DEFAULT false,
	`buy_old_count` int NOT NULL DEFAULT 1,
	`buy_set` boolean NOT NULL DEFAULT false,
	`buy_other` boolean NOT NULL DEFAULT false,
	`buy_other_text` varchar(255) NOT NULL DEFAULT '',
	CONSTRAINT `user_plan_items_plan_id_booth_id_pk` PRIMARY KEY(`plan_id`,`booth_id`),
	CONSTRAINT `user_plan_items_plan_id_user_plans_id_fk` FOREIGN KEY (`plan_id`) REFERENCES `user_plans`(`id`) ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE INDEX `user_plan_items_order_idx` ON `user_plan_items` (`plan_id`,`sort_order`);
