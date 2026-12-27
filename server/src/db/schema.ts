import { boolean, char, date, datetime, double, index, int, json, longtext, mysqlTable, primaryKey, text, timestamp, uniqueIndex, varchar } from 'drizzle-orm/mysql-core'

export const users = mysqlTable('users', {
  id: char('id', { length: 36 }).primaryKey(),
  internal_id: int('internal_id').autoincrement().notNull().unique(),
  username: varchar('username', { length: 32 }).notNull().unique(),
  password_hash: varchar('password_hash', { length: 255 }).notNull(),
  permission_level: int('permission_level').notNull().default(0),
  created_at: datetime('created_at').notNull(),
})

export const sessions = mysqlTable('sessions', {
  token_hash: char('token_hash', { length: 64 }).primaryKey(),
  user_id: char('user_id', { length: 36 }).notNull().references(() => users.id, { onDelete: 'cascade' }),
  expires_at: datetime('expires_at').notNull(),
}, table => [index('sessions_expiry_idx').on(table.expires_at)])

export const twitterAccounts = mysqlTable('twitter_accounts', {
  id: int('id').primaryKey(),
  api_key: text('api_key'),
  enabled: boolean('enabled').notNull().default(true),
  usage_count: int('usage_count').notNull().default(0),
  locked: boolean('locked').notNull().default(false),
  refill_at: datetime('refill_at', { fsp: 3 }).notNull(),
  admin_warning_at: datetime('admin_warning_at', { fsp: 3 }),
  admin_warning_user_id: char('admin_warning_user_id', { length: 36 }),
})

export const twitterUserUsage = mysqlTable('twitter_user_usage', {
  identity: char('identity', { length: 64 }).primaryKey(),
  usage_count: int('usage_count').notNull().default(0),
  refill_at: datetime('refill_at', { fsp: 3 }).notNull(),
})

export const registrationGate = mysqlTable('registration_gate', {
  id: int('id').primaryKey(),
})

export const globalSettings = mysqlTable('global_settings', {
  id: int('id').primaryKey(),
  activity_log_enabled: boolean('activity_log_enabled').notNull().default(false),
  twitterapi_io_credits: int('twitterapi_io_credits'),
  twitterapi_io_max_credits: int('twitterapi_io_max_credits'),
  twitterapi_io_credits_updated_at: datetime('twitterapi_io_credits_updated_at', { fsp: 3 }),
})

export const twitterApiIoLogs = mysqlTable('twitterapi_io_logs', {
  id: int('id').autoincrement().primaryKey(),
  summary: varchar('summary', { length: 255 }).notNull(),
  created_at: datetime('created_at', { fsp: 3 }).notNull(),
  credits_used: int('credits_used').notNull(),
  status: varchar('status', { length: 16 }).notNull(),
  result_count: int('result_count').notNull().default(0),
  error_message: varchar('error_message', { length: 500 }),
}, table => [index('twitterapi_io_logs_created_idx').on(table.created_at)])

export const registrationEvents = mysqlTable('registration_events', {
  id: int('id').primaryKey().autoincrement(),
  ip_hash: char('ip_hash', { length: 64 }).notNull(),
  created_at: datetime('created_at', { fsp: 3 }).notNull(),
}, table => [index('registration_events_created_idx').on(table.created_at),
  index('registration_events_ip_idx').on(table.ip_hash, table.created_at)])

export const userFavorites = mysqlTable('user_favorites', {
  user_id: int('user_id').notNull().references(() => users.internal_id, { onDelete: 'cascade' }),
  circle_id: varchar('circle_id', { length: 32 }).notNull(),
  colour: char('colour', { length: 7 }),
  memo: text('memo').notNull(),
}, table => [primaryKey({ columns: [table.user_id, table.circle_id] })])

export const userCorporateFavorites = mysqlTable('user_corporate_favorites', {
  user_id: int('user_id').notNull().references(() => users.internal_id, { onDelete: 'cascade' }),
  booth_id: varchar('booth_id', { length: 32 }).notNull(),
  colour: char('colour', { length: 7 }),
  memo: text('memo').notNull(),
}, table => [primaryKey({ columns: [table.user_id, table.booth_id] })])

export const userColourPriorities = mysqlTable('user_colour_priorities', {
  user_id: int('user_id').notNull().references(() => users.internal_id, { onDelete: 'cascade' }),
  colour: char('colour', { length: 7 }).notNull(),
  priority: int('priority').notNull(),
  coefficient: double('coefficient').notNull().default(1),
}, table => [primaryKey({ columns: [table.user_id, table.colour] })])

export interface SavedRoute {
  side: '東' | '西南'
  stops: ({ hallGroup: string; island: string; number: string; suffix: 'a' | 'b' | 'ab' }
    | { type: 'waypoint'; id: string; x: number; y: number; anchorX: number; anchorY: number; level: number; insideHall: boolean })[]
}

export const userMapRoutes = mysqlTable('user_map_routes', {
  user_id: int('user_id').notNull().references(() => users.internal_id, { onDelete: 'cascade' }),
  event_id: varchar('event_id', { length: 32 }).notNull(),
  weekday: char('weekday', { length: 1 }).notNull(),
  route: json('route').$type<SavedRoute>().notNull(),
}, table => [primaryKey({ columns: [table.user_id, table.event_id, table.weekday] })])

export const userPlans = mysqlTable('user_plans', {
  id: varchar('id', { length: 36 }).primaryKey(),
  user_id: int('user_id').notNull().references(() => users.internal_id, { onDelete: 'cascade' }),
  event_id: varchar('event_id', { length: 32 }).notNull(),
  share_token: varchar('share_token', { length: 32 }).notNull().unique(),
  created_at: datetime('created_at', { fsp: 3 }).notNull(),
  updated_at: datetime('updated_at', { fsp: 3 }).notNull(),
}, table => [
  uniqueIndex('user_plans_user_event_idx').on(table.user_id, table.event_id),
])

export const userPlanItems = mysqlTable('user_plan_items', {
  plan_id: varchar('plan_id', { length: 36 }).notNull().references(() => userPlans.id, { onDelete: 'cascade' }),
  booth_id: varchar('booth_id', { length: 32 }).notNull(),
  sort_order: int('sort_order').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  purchased: boolean('purchased').notNull().default(false),
  purchased_by: int('purchased_by').references(() => users.internal_id, { onDelete: 'set null' }),
  budget: int('budget'),
  buy_new: boolean('buy_new').notNull().default(false),
  buy_old: boolean('buy_old').notNull().default(false),
  buy_old_count: int('buy_old_count').notNull().default(1),
  buy_set: boolean('buy_set').notNull().default(false),
  buy_other: boolean('buy_other').notNull().default(false),
  buy_other_text: varchar('buy_other_text', { length: 255 }).notNull().default(''),
}, table => [
  primaryKey({ columns: [table.plan_id, table.booth_id] }),
  index('user_plan_items_order_idx').on(table.plan_id, table.sort_order),
])

export type PlanSharePermission = 'read' | 'progress' | 'edit'

export const planShares = mysqlTable('plan_shares', {
  id: varchar('id', { length: 36 }).primaryKey(),
  plan_id: varchar('plan_id', { length: 36 }).notNull().references(() => userPlans.id, { onDelete: 'cascade' }),
  owner_user_id: int('owner_user_id').notNull().references(() => users.internal_id, { onDelete: 'cascade' }),
  token: varchar('token', { length: 32 }).notNull().unique(),
  name: varchar('name', { length: 80 }).notNull(),
  permission: varchar('permission', { length: 16 }).$type<PlanSharePermission>().notNull().default('read'),
  active: boolean('active').notNull().default(true),
  created_at: datetime('created_at', { fsp: 3 }).notNull(),
  updated_at: datetime('updated_at', { fsp: 3 }).notNull(),
}, table => [
  index('plan_shares_owner_idx').on(table.owner_user_id, table.created_at),
  index('plan_shares_plan_idx').on(table.plan_id),
])

export const userReceivedPlanShares = mysqlTable('user_received_plan_shares', {
  user_id: int('user_id').notNull().references(() => users.internal_id, { onDelete: 'cascade' }),
  share_token: varchar('share_token', { length: 32 }).notNull(),
  plan_id: varchar('plan_id', { length: 36 }).notNull().references(() => userPlans.id, { onDelete: 'cascade' }),
  first_opened_at: datetime('first_opened_at', { fsp: 3 }).notNull(),
  last_opened_at: datetime('last_opened_at', { fsp: 3 }).notNull(),
}, table => [
  primaryKey({ columns: [table.user_id, table.share_token] }),
  index('user_received_plan_shares_user_idx').on(table.user_id, table.last_opened_at),
])

export interface MapRectangle { x: number; y: number; width: number; height: number }

export const events = mysqlTable('events', {
  id: varchar('id', { length: 32 }).primaryKey(),
  series_code: varchar('series_code', { length: 8 }).notNull(),
  branch_code: varchar('branch_code', { length: 8 }),
  edition_code: varchar('edition_code', { length: 12 }).notNull(),
  name: varchar('name', { length: 128 }).notNull(),
  short_name: varchar('short_name', { length: 32 }).notNull(),
  start_date: date('start_date', { mode: 'string' }).notNull(),
  end_date: date('end_date', { mode: 'string' }).notNull(),
  venue_id: varchar('venue_id', { length: 32 }),
  catalog_prefix: varchar('catalog_prefix', { length: 8 }),
  has_data: boolean('has_data').notNull().default(false),
  created_at: timestamp('created_at').notNull().defaultNow(),
  updated_at: timestamp('updated_at').notNull().defaultNow().onUpdateNow(),
}, table => [index('idx_events_series_date').on(table.series_code, table.start_date)])

export type EventRecord = typeof events.$inferSelect
export type NewEventRecord = typeof events.$inferInsert

export const circles = mysqlTable('circles', {
  circle_id: varchar('circle_id', { length: 32 }).primaryKey(),
  circle_name: varchar('circle_name', { length: 255 }).notNull(),
  circle_name_reading: varchar('circle_name_reading', { length: 1024 }),
  author_name: varchar('author_name', { length: 255 }),
  genre: varchar('genre', { length: 255 }),
  genre_code: varchar('genre_code', { length: 16 }),
  // Drizzle emits updates in schema order; invalidate history before changing the Pixiv ID.
  pixiv_images_updated_at: datetime('pixiv_images_updated_at'),
  pixiv_id: varchar('pixiv_id', { length: 32 }),
  twitter_images_updated_at: datetime('twitter_images_updated_at'),
  shinagaki_updated_at: datetime('shinagaki_updated_at', { fsp: 3 }),
  twitter_number_id: varchar('twitter_number_id', { length: 32 }),
  twitter_id: varchar('twitter_id', { length: 64 }),
  circle_appeal: longtext('circle_appeal'),
  tags: longtext('tags'),
  images: text('images').notNull(),
}, table => [
  index('circles_pixiv_id_idx').on(table.pixiv_id),
  index('circles_twitter_id_idx').on(table.twitter_id),
  index('circles_twitter_number_id_idx').on(table.twitter_number_id),
])

export type Circle = typeof circles.$inferInsert

export const booths = mysqlTable('booths', {
  id: varchar('id', { length: 32 }).primaryKey(),
  event_id: varchar('event_id', { length: 32 }).notNull(),
  comiket: int('comiket').notNull(),
  weekday: char('weekday', { length: 1 }).notNull(),
  hall: varchar('hall', { length: 16 }).notNull(),
  island_code: varchar('island_code', { length: 32 }).notNull(),
  booth_number: char('booth_number', { length: 2 }).notNull(),
  booth_suffix: varchar('booth_suffix', { length: 2 }),
  circle_id: varchar('circle_id', { length: 32 }).notNull(),
  source_url: text('source_url').notNull(),
  last_crawled_at: datetime('last_crawled_at', { mode: 'string' }).notNull(),
}, table => [
  index('booths_event_id_idx').on(table.event_id),
  index('booths_circle_id_idx').on(table.circle_id),
  index('booths_location_idx').on(table.event_id, table.weekday, table.hall, table.island_code, table.booth_number, table.booth_suffix),
])

export type BoothRow = typeof booths.$inferInsert
export type Booth = BoothRow & Circle

export const crawlJobs = mysqlTable('crawl_jobs', {
  id: varchar('id', { length: 36 }).primaryKey(),
  state: longtext('state').notNull(),
  updated_at: datetime('updated_at').notNull(),
})

export const circleListCache = mysqlTable('circle_list_cache', {
  id: varchar('id', { length: 32 }).primaryKey(),
  state: longtext('state').notNull(),
})

export const imagesPixiv = mysqlTable('images_pixiv', {
  image_id: varchar('image_id', { length: 32 }).primaryKey(),
  pixiv_id: varchar('pixiv_id', { length: 32 }).notNull(),
}, table => [index('images_pixiv_user_idx').on(table.pixiv_id)])

export const pixivTwitterAbsences = mysqlTable('pixiv_twitter_absences', {
  pixiv_id: varchar('pixiv_id', { length: 32 }).primaryKey(),
  checked_at: datetime('checked_at', { fsp: 3 }).notNull(),
  source: varchar('source', { length: 16 }).$type<'app' | 'web'>().notNull().default('app'),
})

export const socialImageLists = mysqlTable('social_image_lists', {
  provider: varchar('provider', { length: 16 }).notNull(),
  artist_id: varchar('artist_id', { length: 32 }).notNull(),
  checked_at: datetime('checked_at', { fsp: 3 }).notNull(),
  images: json('images').$type<unknown>().notNull(),
}, table => [primaryKey({ columns: [table.provider, table.artist_id] })])

export const shinagakiHistoryChecks = mysqlTable('shinagaki_history_checks', {
  twitter_number_id: varchar('twitter_number_id', { length: 32 }).notNull(),
  event_key: varchar('event_key', { length: 32 }).notNull(),
  checked_at: datetime('checked_at', { fsp: 3 }).notNull(),
}, table => [primaryKey({ columns: [table.twitter_number_id, table.event_key] })])

export const imagesTwitter = mysqlTable('images_twitter', {
  image_id: varchar('image_id', { length: 32 }).primaryKey(),
  twitter_number_id: varchar('twitter_number_id', { length: 32 }).notNull(),
  tweet_id: varchar('tweet_id', { length: 32 }),
  tweet_created_at: datetime('tweet_created_at', { fsp: 3 }),
  media_index: int('media_index'),
}, table => [index('images_twitter_user_idx').on(table.twitter_number_id)])

export const mapVacancies = mysqlTable('map_vacancies', {
  event_id: varchar('event_id', { length: 32 }).notNull(),
  comiket: int('comiket').notNull(),
  weekday: char('weekday', { length: 1 }).notNull(),
  hall: varchar('hall', { length: 16 }).notNull(),
  hall_group: varchar('hall_group', { length: 16 }).notNull(),
  island_code: varchar('island_code', { length: 32 }).notNull(),
  booth_number: char('booth_number', { length: 2 }).notNull(),
  booth_suffix: char('booth_suffix', { length: 1 }).notNull(),
  map_booth_id: varchar('map_booth_id', { length: 128 }).notNull(),
  checked_at: datetime('checked_at', { mode: 'string' }).notNull(),
}, table => [index('map_vacancies_event_idx').on(table.event_id),
  primaryKey({ columns: [table.event_id, table.weekday, table.hall_group, table.island_code, table.booth_number, table.booth_suffix] })])

export const mapVacancyRegions = mysqlTable('map_vacancy_regions', {
  event_id: varchar('event_id', { length: 32 }).notNull(),
  weekday: char('weekday', { length: 1 }).notNull(),
  hall_group: varchar('hall_group', { length: 16 }).notNull(),
  rectangles: json('rectangles').$type<MapRectangle[]>().notNull(),
  checked_at: datetime('checked_at', { mode: 'string' }).notNull(),
}, table => [primaryKey({ columns: [table.event_id, table.weekday, table.hall_group] })])

export const mapGenres = mysqlTable('map_genres', {
  event_id: varchar('event_id', { length: 32 }).notNull(),
  weekday: char('weekday', { length: 1 }).notNull(),
  genre_key: varchar('genre_key', { length: 300 }).notNull(),
  genre: varchar('genre', { length: 255 }),
  genre_code: varchar('genre_code', { length: 16 }),
  color: char('color', { length: 7 }).notNull(),
  circle_count: int('circle_count').notNull(),
  checked_at: datetime('checked_at', { mode: 'string' }).notNull(),
}, table => [primaryKey({ columns: [table.event_id, table.weekday, table.genre_key] })])

export const genreTranslations = mysqlTable('genre_translations', {
  name_hash: char('name_hash', { length: 64 }).notNull(),
  language: char('language', { length: 2 }).notNull(),
  source: varchar('source', { length: 255 }).notNull(),
  translation: varchar('translation', { length: 255 }).notNull(),
}, table => [primaryKey({ columns: [table.name_hash, table.language] })])

export const boothTextTranslations = mysqlTable('booth_text_translations', {
  source_hash: char('source_hash', { length: 64 }).notNull(),
  field: varchar('field', { length: 16 }).notNull(),
  language: char('language', { length: 2 }).notNull(),
  translation: longtext('translation').notNull(),
}, table => [primaryKey({ columns: [table.source_hash, table.field, table.language] })])

export const mapGenreRegions = mysqlTable('map_genre_regions', {
  event_id: varchar('event_id', { length: 32 }).notNull(),
  weekday: char('weekday', { length: 1 }).notNull(),
  hall_group: varchar('hall_group', { length: 16 }).notNull(),
  genre_key: varchar('genre_key', { length: 300 }).notNull(),
  rectangles: json('rectangles').$type<MapRectangle[]>().notNull(),
}, table => [primaryKey({ columns: [table.event_id, table.weekday, table.hall_group, table.genre_key] })])

export const corporateBooths = mysqlTable('corporate_booths', {
  id: varchar('id', { length: 32 }).primaryKey(),
  event_id: varchar('event_id', { length: 32 }).notNull().default(''),
  booth_name: varchar('booth_name', { length: 255 }).notNull(),
  booth_number: varchar('booth_number', { length: 32 }).notNull(),
  description: longtext('description'),
  official_url: text('official_url'),
  image: varchar('image', { length: 128 }),
  source_url: text('source_url').notNull(),
  last_crawled_at: datetime('last_crawled_at', { mode: 'string' }).notNull(),
}, table => [
  index('corporate_booths_event_id_idx').on(table.event_id),
  index('corporate_booths_number_idx').on(table.booth_number),
])

export type CorporateBoothRow = typeof corporateBooths.$inferInsert
