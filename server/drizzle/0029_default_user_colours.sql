INSERT INTO `user_colour_priorities` (`user_id`, `colour`, `priority`, `coefficient`)
SELECT
  missing.`user_id`,
  missing.`colour`,
  missing.`base_priority` + ROW_NUMBER() OVER (PARTITION BY missing.`user_id` ORDER BY missing.`ord`),
  missing.`coefficient`
FROM (
  SELECT
    u.`internal_id` AS `user_id`,
    d.`colour`,
    d.`coefficient`,
    d.`ord`,
    COALESCE(m.`max_priority`, -1) AS `base_priority`
  FROM `users` u
  CROSS JOIN (
    SELECT 1 AS `ord`, '#00B5FF' AS `colour`, 2 AS `coefficient`
    UNION ALL SELECT 2, '#FF0000', 4
    UNION ALL SELECT 3, '#FF00FF', 2
    UNION ALL SELECT 4, '#FF944A', 0
    UNION ALL SELECT 5, '#FFF700', 0
    UNION ALL SELECT 6, '#00B54A', 1
    UNION ALL SELECT 7, '#0000FF', 0
    UNION ALL SELECT 8, '#808080', 1
    UNION ALL SELECT 9, '#8B5CF6', 1
    UNION ALL SELECT 10, '#14B8A6', 1
    UNION ALL SELECT 11, '#795548', 1
  ) d
  LEFT JOIN (
    SELECT `user_id`, MAX(`priority`) AS `max_priority`
    FROM `user_colour_priorities`
    GROUP BY `user_id`
  ) m ON m.`user_id` = u.`internal_id`
  LEFT JOIN `user_colour_priorities` existing
    ON existing.`user_id` = u.`internal_id` AND existing.`colour` = d.`colour`
  WHERE existing.`colour` IS NULL
) missing;
