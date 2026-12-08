CREATE TABLE IF NOT EXISTS `circles` (
  `circle_id` varchar(32) NOT NULL,
  `circle_name` varchar(255) NOT NULL,
  `circle_name_reading` varchar(1024),
  `author_name` varchar(255),
  `genre` varchar(255),
  `genre_code` varchar(16),
  `pixiv_images_updated_at` datetime,
  `pixiv_id` varchar(32),
  `twitter_images_updated_at` datetime,
  `shinagaki_updated_at` datetime(3),
  `twitter_number_id` varchar(32),
  `twitter_id` varchar(64),
  `circle_appeal` longtext,
  `tags` longtext,
  `images` text NOT NULL,
  CONSTRAINT `circles_circle_id` PRIMARY KEY (`circle_id`),
  INDEX `circles_pixiv_id_idx` (`pixiv_id`),
  INDEX `circles_twitter_id_idx` (`twitter_id`),
  INDEX `circles_twitter_number_id_idx` (`twitter_number_id`)
);
--> statement-breakpoint
UPDATE `booths`
SET `circle_id` = TRIM(`circle_id`)
WHERE `circle_id` IS NOT NULL;
--> statement-breakpoint
INSERT INTO `circles` (
  `circle_id`, `circle_name`, `circle_name_reading`, `author_name`,
  `genre`, `genre_code`,
  `pixiv_images_updated_at`, `pixiv_id`,
  `twitter_images_updated_at`, `shinagaki_updated_at`, `twitter_number_id`, `twitter_id`,
  `circle_appeal`, `tags`, `images`
)
SELECT
  b.`circle_id`, b.`circle_name`, b.`circle_name_reading`, b.`author_name`,
  b.`genre`, b.`genre_code`,
  b.`pixiv_images_updated_at`, b.`pixiv_id`,
  b.`twitter_images_updated_at`, b.`shinagaki_updated_at`, b.`twitter_number_id`, b.`twitter_id`,
  b.`circle_appeal`, b.`tags`, b.`images`
FROM `booths` b
WHERE NULLIF(b.`circle_id`, '') IS NOT NULL
ORDER BY b.`last_crawled_at` ASC, b.`id` ASC
ON DUPLICATE KEY UPDATE
  `circle_name` = VALUES(`circle_name`),
  `circle_name_reading` = COALESCE(VALUES(`circle_name_reading`), `circles`.`circle_name_reading`),
  `author_name` = COALESCE(VALUES(`author_name`), `circles`.`author_name`),
  `genre` = COALESCE(VALUES(`genre`), `circles`.`genre`),
  `genre_code` = COALESCE(VALUES(`genre_code`), `circles`.`genre_code`),
  `pixiv_images_updated_at` = COALESCE(VALUES(`pixiv_images_updated_at`), `circles`.`pixiv_images_updated_at`),
  `pixiv_id` = COALESCE(VALUES(`pixiv_id`), `circles`.`pixiv_id`),
  `twitter_images_updated_at` = COALESCE(VALUES(`twitter_images_updated_at`), `circles`.`twitter_images_updated_at`),
  `shinagaki_updated_at` = COALESCE(VALUES(`shinagaki_updated_at`), `circles`.`shinagaki_updated_at`),
  `twitter_number_id` = COALESCE(VALUES(`twitter_number_id`), `circles`.`twitter_number_id`),
  `twitter_id` = COALESCE(VALUES(`twitter_id`), `circles`.`twitter_id`),
  `circle_appeal` = COALESCE(VALUES(`circle_appeal`), `circles`.`circle_appeal`),
  `tags` = COALESCE(VALUES(`tags`), `circles`.`tags`),
  `images` = VALUES(`images`);
--> statement-breakpoint
UPDATE `booths` b
LEFT JOIN `circles` existing ON existing.`circle_id` = CONCAT('000', b.`id`)
SET b.`circle_id` = CASE
  WHEN existing.`circle_id` IS NULL THEN CONCAT('000', b.`id`)
  ELSE CONCAT('000', b.`id`, '0')
END
WHERE NULLIF(b.`circle_id`, '') IS NULL;
--> statement-breakpoint
INSERT IGNORE INTO `circles` (
  `circle_id`, `circle_name`, `circle_name_reading`, `author_name`,
  `genre`, `genre_code`,
  `pixiv_images_updated_at`, `pixiv_id`,
  `twitter_images_updated_at`, `shinagaki_updated_at`, `twitter_number_id`, `twitter_id`,
  `circle_appeal`, `tags`, `images`
)
SELECT
  b.`circle_id`, b.`circle_name`, b.`circle_name_reading`, b.`author_name`,
  b.`genre`, b.`genre_code`,
  b.`pixiv_images_updated_at`, b.`pixiv_id`,
  b.`twitter_images_updated_at`, b.`shinagaki_updated_at`, b.`twitter_number_id`, b.`twitter_id`,
  b.`circle_appeal`, b.`tags`, b.`images`
FROM `booths` b
LEFT JOIN `circles` c ON c.`circle_id` = b.`circle_id`
WHERE c.`circle_id` IS NULL;
--> statement-breakpoint
ALTER TABLE `user_favorites`
  ADD COLUMN `circle_id` varchar(32) NULL;
--> statement-breakpoint
UPDATE `user_favorites` uf
LEFT JOIN `booths` b ON b.`id` = uf.`booth_id`
SET uf.`circle_id` = COALESCE(NULLIF(TRIM(b.`circle_id`), ''), CONCAT('000', uf.`booth_id`));
--> statement-breakpoint
DELETE uf1 FROM `user_favorites` uf1
INNER JOIN `user_favorites` uf2
  ON uf1.`user_id` = uf2.`user_id`
 AND uf1.`circle_id` = uf2.`circle_id`
 AND uf1.`booth_id` < uf2.`booth_id`;
--> statement-breakpoint
ALTER TABLE `user_favorites`
  MODIFY COLUMN `circle_id` varchar(32) NOT NULL,
  DROP PRIMARY KEY,
  ADD PRIMARY KEY (`user_id`, `circle_id`),
  DROP COLUMN `booth_id`;
--> statement-breakpoint
ALTER TABLE `booths`
  MODIFY COLUMN `circle_id` varchar(32) NOT NULL,
  ADD INDEX `booths_circle_id_idx` (`circle_id`),
  DROP COLUMN `circle_name`,
  DROP COLUMN `circle_name_reading`,
  DROP COLUMN `author_name`,
  DROP COLUMN `genre`,
  DROP COLUMN `genre_code`,
  DROP COLUMN `pixiv_images_updated_at`,
  DROP COLUMN `pixiv_id`,
  DROP COLUMN `twitter_images_updated_at`,
  DROP COLUMN `shinagaki_updated_at`,
  DROP COLUMN `twitter_number_id`,
  DROP COLUMN `twitter_id`,
  DROP COLUMN `circle_appeal`,
  DROP COLUMN `tags`,
  DROP COLUMN `images`;
