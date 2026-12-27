CREATE TABLE IF NOT EXISTS `corporate_booths` (
	`id` varchar(32) NOT NULL,
	`booth_name` varchar(255) NOT NULL,
	`booth_number` varchar(32) NOT NULL,
	`description` longtext,
	`official_url` text,
	`image` varchar(128),
	`source_url` text NOT NULL,
	`last_crawled_at` datetime NOT NULL,
	CONSTRAINT `corporate_booths_id` PRIMARY KEY(`id`),
	INDEX `corporate_booths_number_idx` (`booth_number`)
);
