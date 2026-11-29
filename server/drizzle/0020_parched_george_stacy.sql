CREATE TABLE `booth_text_translations` (
	`source_hash` char(64) NOT NULL,
	`field` varchar(16) NOT NULL,
	`language` char(2) NOT NULL,
	`translation` longtext NOT NULL,
	CONSTRAINT `booth_text_translations_source_hash_field_language_pk` PRIMARY KEY(`source_hash`,`field`,`language`)
);
