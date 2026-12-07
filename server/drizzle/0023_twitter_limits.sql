ALTER TABLE `users` ADD `permission_level` int DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE `users` SET `permission_level` = CASE WHEN `is_admin` THEN 2 ELSE 1 END;
--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `is_admin`;
--> statement-breakpoint
CREATE TABLE `twitter_accounts` (
  `id` int NOT NULL,
  `api_key` text,
  `enabled` boolean DEFAULT true NOT NULL,
  `usage_count` int DEFAULT 0 NOT NULL,
  `locked` boolean DEFAULT false NOT NULL,
  `refill_at` datetime(3) NOT NULL,
  `admin_warning_at` datetime(3),
  `admin_warning_user_id` char(36),
  CONSTRAINT `twitter_accounts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `twitter_user_usage` (
  `identity` char(64) NOT NULL,
  `usage_count` int DEFAULT 0 NOT NULL,
  `refill_at` datetime(3) NOT NULL,
  CONSTRAINT `twitter_user_usage_identity` PRIMARY KEY(`identity`)
);
--> statement-breakpoint
CREATE TABLE `registration_gate` (
  `id` int NOT NULL,
  CONSTRAINT `registration_gate_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
INSERT INTO `registration_gate` (`id`) VALUES (1);
--> statement-breakpoint
CREATE TABLE `registration_events` (
  `id` int AUTO_INCREMENT NOT NULL,
  `ip_hash` char(64) NOT NULL,
  `created_at` datetime(3) NOT NULL,
  CONSTRAINT `registration_events_id` PRIMARY KEY(`id`),
  INDEX `registration_events_created_idx` (`created_at`),
  INDEX `registration_events_ip_idx` (`ip_hash`,`created_at`)
);
