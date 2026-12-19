CREATE TABLE IF NOT EXISTS `plan_shares` (
	`id` varchar(36) NOT NULL,
	`plan_id` varchar(36) NOT NULL,
	`owner_user_id` int NOT NULL,
	`token` varchar(32) NOT NULL,
	`name` varchar(80) NOT NULL,
	`permission` varchar(16) NOT NULL DEFAULT 'read',
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `plan_shares_id` PRIMARY KEY(`id`),
	CONSTRAINT `plan_shares_token_unique` UNIQUE(`token`),
	INDEX `plan_shares_owner_idx` (`owner_user_id`,`created_at`),
	INDEX `plan_shares_plan_idx` (`plan_id`),
	CONSTRAINT `plan_shares_plan_id_user_plans_id_fk` FOREIGN KEY (`plan_id`) REFERENCES `user_plans`(`id`) ON DELETE cascade ON UPDATE no action,
	CONSTRAINT `plan_shares_owner_user_id_users_internal_id_fk` FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`internal_id`) ON DELETE cascade ON UPDATE no action
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `user_received_plan_shares` (
	`user_id` int NOT NULL,
	`share_token` varchar(32) NOT NULL,
	`plan_id` varchar(36) NOT NULL,
	`first_opened_at` datetime(3) NOT NULL,
	`last_opened_at` datetime(3) NOT NULL,
	CONSTRAINT `user_received_plan_shares_user_id_share_token_pk` PRIMARY KEY(`user_id`,`share_token`),
	INDEX `user_received_plan_shares_user_idx` (`user_id`,`last_opened_at`),
	CONSTRAINT `user_received_plan_shares_user_id_users_internal_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`internal_id`) ON DELETE cascade ON UPDATE no action,
	CONSTRAINT `user_received_plan_shares_plan_id_user_plans_id_fk` FOREIGN KEY (`plan_id`) REFERENCES `user_plans`(`id`) ON DELETE cascade ON UPDATE no action
);
