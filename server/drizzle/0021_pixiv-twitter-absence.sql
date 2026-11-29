CREATE TABLE `pixiv_twitter_absences` (
	`pixiv_id` varchar(32) NOT NULL,
	`checked_at` datetime(3) NOT NULL,
	CONSTRAINT `pixiv_twitter_absences_pixiv_id` PRIMARY KEY(`pixiv_id`)
);

