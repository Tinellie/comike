ALTER TABLE `corporate_booths` ADD `event_id` varchar(32) NOT NULL DEFAULT '';
--> statement-breakpoint
UPDATE `corporate_booths` SET `event_id` = LEFT(`id`, 3) WHERE `event_id` = '' AND `id` REGEXP '^[0-9]{4,}';
--> statement-breakpoint
CREATE INDEX `corporate_booths_event_id_idx` ON `corporate_booths` (`event_id`);
