CREATE TABLE `global_settings` (
	`id` int NOT NULL,
	`activity_log_enabled` boolean NOT NULL DEFAULT false,
	`twitterapi_io_credits` int,
	`twitterapi_io_max_credits` int,
	`twitterapi_io_credits_updated_at` datetime(3),
	CONSTRAINT `global_settings_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `twitterapi_io_logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`summary` varchar(255) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`credits_used` int NOT NULL,
	`status` varchar(16) NOT NULL,
	`result_count` int NOT NULL DEFAULT 0,
	`error_message` varchar(500),
	CONSTRAINT `twitterapi_io_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `twitterapi_io_logs_created_idx` ON `twitterapi_io_logs` (`created_at`);
--> statement-breakpoint
INSERT IGNORE INTO `global_settings` (`id`, `activity_log_enabled`) VALUES (1, false);
