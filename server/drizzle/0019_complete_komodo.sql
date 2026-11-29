CREATE TABLE `genre_translations` (
	`name_hash` char(64) NOT NULL,
	`language` char(2) NOT NULL,
	`source` varchar(255) NOT NULL,
	`translation` varchar(255) NOT NULL,
	CONSTRAINT `genre_translations_name_hash_language_pk` PRIMARY KEY(`name_hash`,`language`)
);
