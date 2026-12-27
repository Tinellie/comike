CREATE TABLE `user_corporate_favorites` (
	`user_id` int NOT NULL,
	`booth_id` varchar(32) NOT NULL,
	`colour` char(7),
	`memo` text NOT NULL,
	CONSTRAINT `user_corporate_favorites_user_id_booth_id_pk` PRIMARY KEY(`user_id`,`booth_id`),
	CONSTRAINT `user_corporate_favorites_user_id_users_internal_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`internal_id`) ON DELETE cascade ON UPDATE no action
);
