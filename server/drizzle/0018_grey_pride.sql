CREATE TABLE `user_map_routes` (
	`user_id` int NOT NULL,
	`event_id` varchar(32) NOT NULL,
	`weekday` char(1) NOT NULL,
	`route` json NOT NULL,
	CONSTRAINT `user_map_routes_user_id_event_id_weekday_pk` PRIMARY KEY(`user_id`,`event_id`,`weekday`)
);
--> statement-breakpoint
ALTER TABLE `user_map_routes` ADD CONSTRAINT `user_map_routes_user_id_users_internal_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`internal_id`) ON DELETE cascade ON UPDATE no action;