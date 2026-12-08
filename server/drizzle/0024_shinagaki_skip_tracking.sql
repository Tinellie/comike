CREATE TABLE `shinagaki_history_checks` (
	`twitter_number_id` varchar(32) NOT NULL,
	`event_key` varchar(32) NOT NULL,
	`checked_at` datetime(3) NOT NULL,
	CONSTRAINT `shinagaki_history_checks_twitter_number_id_event_key_pk` PRIMARY KEY(`twitter_number_id`,`event_key`)
);
--> statement-breakpoint
ALTER TABLE `booths` ADD `shinagaki_updated_at` datetime(3);
--> statement-breakpoint
UPDATE `booths` INNER JOIN `social_image_lists` ON `social_image_lists`.`artist_id` = `booths`.`twitter_number_id` AND `social_image_lists`.`provider` = 'shinagaki-new' SET `booths`.`shinagaki_updated_at` = `social_image_lists`.`checked_at`;
--> statement-breakpoint
INSERT IGNORE INTO `shinagaki_history_checks` (`twitter_number_id`, `event_key`, `checked_at`) SELECT `artist_id`, 'c108', `checked_at` FROM `social_image_lists` WHERE `provider` = 'shinagaki-v2' AND `checked_at` >= '2026-08-16 15:00:00';
