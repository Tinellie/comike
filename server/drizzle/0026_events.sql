CREATE TABLE `events` (
  `id` VARCHAR(32) NOT NULL COMMENT '事件短码，如 c109 / m3-2026au',
  `series_code` VARCHAR(8) NOT NULL COMMENT '系列码，如 c / m3 / cc / only',
  `branch_code` VARCHAR(8) NULL COMMENT '分支/地区码，如 super / osa / ba',
  `edition_code` VARCHAR(12) NOT NULL COMMENT '届次码，如 109 / 2026au / 202605',
  `name` VARCHAR(128) NOT NULL COMMENT '展会全称',
  `short_name` VARCHAR(32) NOT NULL COMMENT '界面短称，如 C109',
  `start_date` DATE NOT NULL COMMENT '开始日期 (YYYY-MM-DD)',
  `end_date` DATE NOT NULL COMMENT '结束日期 (YYYY-MM-DD)',
  `venue_id` VARCHAR(32) NULL COMMENT '场馆ID，如 big-sight',
  `catalog_prefix` VARCHAR(8) NULL COMMENT 'Circle.ms 防错届前缀，如 240',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_events_series_date` (`series_code`, `start_date` DESC),
  CONSTRAINT `chk_events_date_range` CHECK (`end_date` >= `start_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
