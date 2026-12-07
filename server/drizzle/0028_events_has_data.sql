ALTER TABLE `events` ADD COLUMN `has_data` boolean NOT NULL DEFAULT false;
--> statement-breakpoint
UPDATE `events` SET `has_data` = true WHERE `id` = 'c109';
