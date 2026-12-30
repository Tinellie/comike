import { and, count, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { db } from '../db/index.js'
import { booths, circles, events, mapVacancies, mapVacancyRegions, mapGenres, mapGenreRegions, userFavorites, users, userColourPriorities, pixivTwitterAbsences } from '../db/schema.js'
import { buildVirtualCircleId } from '../circles/virtualId.js'
import { BoothFilterError, eventDays, hallGroup } from './catalog.js'
import type { BoothQuery, HallGroup } from './catalog.js'
import { colourOrdering } from './colourOrder.js'
import { syncColourPriorities } from '../colours/repository.js'
import { boothImageNames } from './images.js'
import { genreKey, genrePaletteColor } from './genres.js'
import { genreTableCandidates } from '../genreIcons/selection.js'
import type { GenreIconEvent, IconBooth } from '../genreIcons/selection.js'

type Database = Pick<NonNullable<typeof db>, 'select' | 'selectDistinct' | 'transaction' | 'insert'>
type Day = ReturnType<typeof eventDays>['days'][number]

const genreIconColumns = {
  id: booths.id, event_id: booths.event_id, comiket: booths.comiket, weekday: booths.weekday,
  hall: booths.hall, island_code: booths.island_code, booth_number: booths.booth_number,
  booth_suffix: booths.booth_suffix, genre: circles.genre, genre_code: circles.genre_code, images: circles.images,
}

const fullBoothColumns = {
  id: booths.id, event_id: booths.event_id, comiket: booths.comiket,
  circle_name: circles.circle_name, circle_name_reading: circles.circle_name_reading, author_name: circles.author_name,
  weekday: booths.weekday, hall: booths.hall, island_code: booths.island_code,
  booth_number: booths.booth_number, booth_suffix: booths.booth_suffix,
  genre: circles.genre, genre_code: circles.genre_code, circle_id: booths.circle_id,
  pixiv_images_updated_at: circles.pixiv_images_updated_at, pixiv_id: circles.pixiv_id,
  twitter_images_updated_at: circles.twitter_images_updated_at, shinagaki_updated_at: circles.shinagaki_updated_at,
  twitter_number_id: circles.twitter_number_id, twitter_id: circles.twitter_id,
  circle_appeal: circles.circle_appeal, tags: circles.tags, images: circles.images,
  source_url: booths.source_url, last_crawled_at: booths.last_crawled_at,
}

function database() {
  if (!db) throw new Error('DATABASE_URL is not configured')
  return db
}

function presentation<T extends { id: string; comiket: number; weekday: string; hall: string; island_code: string; images: string }>(
  row: T, groups: HallGroup[], days: Day[],
) {
  const images = boothImageNames(row)
  const day = days.find(day => day.weekday === row.weekday)
  if (!day) throw new Error(`Booth ${row.id} 的曜日不在活动日期中`)
  return {
    ...row, images,
    imageUrls: images.map(name => `/api/booths/images/c${row.comiket}/${name}`),
    dayLabel: day.label, dayOrder: day.order,
    hallGroup: hallGroup(groups, row.hall, row.island_code),
  }
}

export class MysqlBoothRepository {
  private readonly loadGroups: () => Promise<HallGroup[]>
  private readonly connection: Database | undefined

  constructor(loadGroups: () => Promise<HallGroup[]>, connection?: Database) {
    this.loadGroups = loadGroups
    this.connection = connection
  }

  private get database() { return this.connection ?? database() }

  async twitterCompletionCandidates(boothIds: readonly string[]) {
    if (!boothIds.length) return []
    const pixivId = sql<string>`trim(${circles.pixiv_id})`
    return this.database.select({ id: booths.id, pixivId }).from(booths)
      .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .leftJoin(pixivTwitterAbsences, and(eq(pixivTwitterAbsences.pixiv_id, pixivId),
        eq(pixivTwitterAbsences.source, 'web')))
      .where(and(inArray(booths.id, [...boothIds]), sql`nullif(${pixivId}, '') is not null`,
        sql`nullif(trim(${circles.twitter_id}), '') is null`, isNull(pixivTwitterAbsences.pixiv_id)))
      .orderBy(pixivId, booths.id)
  }

  async recordPixivTwitterAbsence(pixivId: string) {
    if (!/^[1-9]\d{0,31}$/.test(pixivId)) throw new Error('Pixiv 用户 ID 无效')
    const checkedAt = new Date()
    await this.database.insert(pixivTwitterAbsences).values({ pixiv_id: pixivId, checked_at: checkedAt, source: 'web' })
      .onDuplicateKeyUpdate({ set: { checked_at: checkedAt, source: 'web' } })
  }

  async completeTwitter(boothIds: readonly string[], pixivId: string, twitterId: string) {
    if (!/^[1-9]\d{0,31}$/.test(pixivId) || !/^[a-zA-Z0-9_]{1,15}$/.test(twitterId)) {
      throw new Error('Twitter 补全账号无效')
    }
    if (!boothIds.length) return []
    return this.database.transaction(async tx => {
      const rows = await tx.select({ id: booths.id, circleId: booths.circle_id }).from(booths)
        .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
        .where(and(inArray(booths.id, [...boothIds]), sql`trim(${circles.pixiv_id}) = ${pixivId}`,
          sql`nullif(trim(${circles.twitter_id}), '') is null`))
        .for('update')
      if (!rows.length) return []
      const circleIds = [...new Set(rows.map(row => row.circleId))]
      const [result] = await tx.update(circles).set({
        twitter_images_updated_at: null, shinagaki_updated_at: null, twitter_number_id: null, twitter_id: twitterId,
      }).where(and(inArray(circles.circle_id, circleIds), sql`trim(${circles.pixiv_id}) = ${pixivId}`,
        sql`nullif(trim(${circles.twitter_id}), '') is null`))
      if (result.affectedRows !== circleIds.length) throw new Error('Twitter 补全写入数量不一致')
      return rows.map(({ id }) => ({ id, pixivId, twitterId }))
    })
  }

  async statistics(userId: string) {
    const pixiv = sql`nullif(trim(${circles.pixiv_id}), '')`
    const twitter = sql`nullif(trim(${circles.twitter_id}), '')`
    const columns = {
      booths: count(),
      pixiv: count(pixiv),
      twitter: count(twitter),
      both: count(sql`case when ${pixiv} is not null and ${twitter} is not null then 1 end`),
    }
    const [[total], [favorites]] = await Promise.all([
      this.database.select(columns).from(booths)
        .innerJoin(circles, eq(circles.circle_id, booths.circle_id)),
      this.database.select(columns).from(booths)
        .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
        .innerJoin(userFavorites, eq(userFavorites.circle_id, booths.circle_id))
        .innerJoin(users, eq(users.internal_id, userFavorites.user_id))
        .where(and(eq(users.id, userId), isNotNull(userFavorites.colour))),
    ])
    if (!total || !favorites) throw new Error('Booth statistics aggregate is missing')
    return { total, favorites }
  }

  private async dates(eventId: string) {
    const dates = await this.database.selectDistinct({ weekday: booths.weekday })
      .from(booths).where(eq(booths.event_id, eventId))
    return eventDays(dates.map(date => date.weekday))
  }

  async days(eventId?: string) {
    const latest = this.database.select({
      eventId: booths.event_id,
      comiket: booths.comiket,
    }).from(booths)
      .where(eventId ? eq(booths.event_id, eventId) : undefined)
      .orderBy(...(eventId ? [] : [sql`${booths.comiket} desc`, booths.event_id]))
      .limit(1)
      .as('latest')

    const [event] = await this.database.select({
      eventId: latest.eventId,
      comiket: latest.comiket,
      startDate: events.start_date,
      endDate: events.end_date,
    }).from(latest)
      .leftJoin(events, or(
        sql`binary ${events.catalog_prefix} = binary ${latest.eventId}`,
        sql`binary ${events.id} = binary ${latest.eventId}`,
      ))
      .limit(1)
    if (!event) return eventId ? null : { event: null, days: [], warnings: [] }
    const { days, warning } = await this.dates(event.eventId)
    return {
      event: {
        eventId: event.eventId,
        comiket: event.comiket,
        startDate: event.startDate ?? null,
        endDate: event.endDate ?? null,
      },
      days,
      warnings: warning ? [warning] : [],
    }
  }

  private async locationOptions(eventId: string, groups: HallGroup[]) {
    const locations = await this.database.selectDistinct({
      weekday: booths.weekday, hall: booths.hall, island: booths.island_code, comiket: booths.comiket,
    }).from(booths).where(eq(booths.event_id, eventId))
    if (!locations.length) return null
    const { days, warning } = eventDays(locations.map(location => location.weekday))
    const mapped = new Set(locations.map(location => hallGroup(groups, location.hall, location.island)))
    const halls = [...groups.map(group => group.name), ...[...mapped].filter(name => !groups.some(group => group.name === name))]
      .filter(name => mapped.has(name))
    const warnings = warning ? [warning] : []
    if ([...mapped].some(name => name.includes('未匹配'))) warnings.push('部分 island 未在当前地图中匹配到场馆，已单独列为“未匹配”')
    return { event: { eventId, comiket: locations[0]!.comiket }, days, halls, warnings }
  }

  private async genres(eventId: string, groups: HallGroup[], days: Day[], ordered: boolean) {
    if (!ordered) {
      const rows = await this.database.selectDistinct({ genre: circles.genre }).from(booths)
        .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
        .where(eq(booths.event_id, eventId))
      return rows.map(row => row.genre)
    }
    const ranked = this.database.select({
      genre: circles.genre,
      position: sql<number>`row_number() over (order by ${sql.join(this.locationOrdering(groups, days), sql`, `)}, ${booths.id} asc)`.as('position'),
    }).from(booths).innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(eq(booths.event_id, eventId)).as('ranked')
    const genreRows = days.length ? await this.database.select({ genre: ranked.genre })
      .from(ranked).groupBy(ranked.genre).orderBy(sql`min(${ranked.position})`) : []
    return genreRows.map(row => row.genre)
  }

  private async genreItems(eventId: string, orderedGenres: (string | null)[]) {
    const [counts, mapRows] = await Promise.all([
      this.database.select({
        genre: circles.genre,
        code: circles.genre_code,
        weekday: booths.weekday,
        total: sql<number>`count(*)`,
      }).from(booths)
        .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
        .where(eq(booths.event_id, eventId))
        .groupBy(circles.genre, circles.genre_code, booths.weekday),
      this.database.select({
        key: mapGenres.genre_key,
        genre: mapGenres.genre,
        code: mapGenres.genre_code,
        color: mapGenres.color,
      }).from(mapGenres).where(eq(mapGenres.event_id, eventId)),
    ])

    const colorByKey = new Map<string, string>()
    const colorByName = new Map<string, string>()
    const mapCodeByName = new Map<string, string | null>()
    for (const row of mapRows) {
      colorByKey.set(row.key, row.color)
      const nameKey = row.genre ?? ''
      if (!colorByName.has(nameKey)) colorByName.set(nameKey, row.color)
      if (!mapCodeByName.has(nameKey) && row.code) mapCodeByName.set(nameKey, row.code)
    }

    const grouped = new Map<string, {
      name: string | null
      dayCounts: Record<string, number>
      codeCounts: Map<string | null, number>
      totalCount: number
    }>()

    for (const row of counts) {
      const nameKey = row.genre ?? ''
      const entry = grouped.get(nameKey) ?? {
        name: row.genre,
        dayCounts: {},
        codeCounts: new Map<string | null, number>(),
        totalCount: 0,
      }
      const n = Number(row.total)
      entry.dayCounts[row.weekday] = (entry.dayCounts[row.weekday] ?? 0) + n
      entry.codeCounts.set(row.code, (entry.codeCounts.get(row.code) ?? 0) + n)
      entry.totalCount += n
      grouped.set(nameKey, entry)
    }

    const usedColors = new Set(colorByKey.values())
    let paletteIndex = 0
    const nextColor = () => {
      let color: string
      do { color = genrePaletteColor(paletteIndex++) } while (usedColors.has(color))
      usedColors.add(color)
      return color
    }

    return orderedGenres.map(genre => {
      const nameKey = genre ?? ''
      const entry = grouped.get(nameKey)
      let primaryCode: string | null = mapCodeByName.get(nameKey) ?? null
      if (!primaryCode && entry) {
        let bestCount = -1
        for (const [code, count] of entry.codeCounts.entries()) {
          if (code && count > bestCount) {
            bestCount = count
            primaryCode = code
          }
        }
      }
      const key = genreKey(genre, primaryCode)
      const color = colorByKey.get(key) ?? colorByName.get(nameKey) ?? nextColor()
      const dayCounts = entry?.dayCounts ?? {}
      return {
        key,
        name: genre,
        code: primaryCode,
        color,
        days: Object.keys(dayCounts),
        dayCounts,
        totalCount: entry?.totalCount ?? 0,
      }
    })
  }

  async options(eventId?: string, userId?: string) {
    const [groups, eventRows] = await Promise.all([
      this.loadGroups(),
      this.database.select().from(events).where(eq(events.has_data, true)).orderBy(desc(events.start_date), events.id),
    ])
    const eventList = eventRows.map(row => ({
      eventId: row.catalog_prefix?.trim() || row.id,
      code: row.id,
      shortName: row.short_name,
      comiket: row.series_code === 'c' && /^\d+$/.test(row.edition_code) ? Number(row.edition_code) : 0,
      startDate: row.start_date ?? null,
      endDate: row.end_date ?? null,
    }))
    const event = eventId ? eventList.find(item => item.eventId === eventId || item.code === eventId) : eventList[0]
    if (eventId && !event) return null
    if (!event) return { event: null, events: eventList, days: [], halls: [], genres: [], genreItems: [], colours: [], warnings: [] }
    const options = await this.locationOptions(event.eventId, groups)
    if (!options) return null
    const [genres, colours] = await Promise.all([
      this.genres(event.eventId, groups, options.days, true),
      userId ? this.database.selectDistinct({ colour: userFavorites.colour, priority: userColourPriorities.priority }).from(userFavorites)
        .innerJoin(users, eq(users.internal_id, userFavorites.user_id))
        .innerJoin(booths, eq(booths.circle_id, userFavorites.circle_id))
        .leftJoin(userColourPriorities, and(
          eq(userColourPriorities.user_id, userFavorites.user_id), eq(userColourPriorities.colour, userFavorites.colour),
        ))
        .where(and(eq(users.id, userId), eq(booths.event_id, event.eventId)))
        .orderBy(...colourOrdering(sql`${userFavorites.colour}`, false, sql`${userColourPriorities.priority}`)) : [],
    ])
    const genreItems = await this.genreItems(event.eventId, genres)
    return {
      ...options,
      event,
      events: eventList,
      genres,
      genreItems,
      colours: colours.flatMap(row => row.colour ? [row.colour] : []),
    }
  }

  private groupExpression(groups: HallGroup[]) {
    const branches = groups.filter(group => group.islands.length).map(group =>
      sql`when ${booths.hall} = ${group.direction} and binary ${booths.island_code} in (${sql.join(group.islands.map(code => sql`${code}`), sql`, `)}) then ${group.name}`)
    const fallback = sql`concat(${booths.hall}, '（未匹配）')`
    return branches.length ? sql<string>`case ${sql.join(branches, sql` `)} else ${fallback} end` : fallback
  }

  private locationOrdering(groups: HallGroup[], days: Day[], descending = false) {
    const group = this.groupExpression(groups)
    const day = days.length
      ? sql`case ${sql.join(days.map(day => sql`when ${booths.weekday} = ${day.weekday} then ${day.order}`), sql` `)} else 99 end`
      : sql`99`
    const expressions = [
      { value: day },
      { value: sql`case ${booths.hall} when '東' then 0 when '西' then 1 when '南' then 2 when '北' then 3 else 4 end` },
      { value: sql`cast(substring(${group}, 2) as unsigned)`, reverse: true },
      { value: group },
      { value: sql`${booths.island_code} collate utf8mb4_unicode_ci` },
      { value: sql`cast(${booths.booth_number} as unsigned)` },
      { value: sql`case coalesce(${booths.booth_suffix}, '') when '' then 0 when 'a' then 1 when 'ab' then 2 when 'b' then 3 else 4 end` },
    ]
    return expressions.map(({ value, reverse }) => sql`${value} ${sql.raw(descending !== !!reverse ? 'desc' : 'asc')}`)
  }

  async genreIconEvents(): Promise<GenreIconEvent[]> {
    const rows = await this.database.selectDistinct({
      eventId: booths.event_id, comiket: booths.comiket,
      genre: sql<string | null>`${circles.genre} collate utf8mb4_bin`,
      code: sql<string | null>`${circles.genre_code} collate utf8mb4_bin`,
    }).from(booths).innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .orderBy(sql`${booths.comiket} desc`, booths.event_id)
    const latest = new Map<string, GenreIconEvent>()
    for (const row of rows) {
      const key = genreKey(row.genre, row.code)
      if (!latest.has(key)) latest.set(key, { key, eventId: row.eventId, comiket: row.comiket })
    }
    return [...latest.values()]
  }

  async genreIconCandidates(events: GenreIconEvent[]) {
    const groups = await this.loadGroups()
    const candidates = new Map<string, IconBooth[]>()
    for (const eventId of new Set(events.map(event => event.eventId))) {
      const { days } = await this.dates(eventId)
      const rows = await this.database.select(genreIconColumns).from(booths)
        .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
        .where(eq(booths.event_id, eventId))
        .orderBy(...this.locationOrdering(groups, days).slice(0, -1), booths.id)
      const tables = genreTableCandidates(rows)
      for (const event of events.filter(event => event.eventId === eventId)) {
        candidates.set(event.key, tables.get(event.key) ?? [])
      }
    }
    return candidates
  }

  async genreIconBooth(id: string): Promise<IconBooth | null> {
    const [row] = await this.database.select(genreIconColumns).from(booths)
      .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(eq(booths.id, id)).limit(1)
    return row ?? null
  }

  async list(query: BoothQuery, userId?: string) {
    const groups = await this.loadGroups()
    const options = await this.locationOptions(query.eventId, groups)
    if (!options?.event) return null
    const emptySelection = query.days?.length === 0 || query.halls?.length === 0 || query.genres?.length === 0 || query.colours?.length === 0
    const orderedGenres = query.sort === 'genre' && !emptySelection
    const genres = orderedGenres || query.genres?.length
      ? await this.genres(query.eventId, groups, options.days, orderedGenres) : []
    if (query.days?.some(day => !options.days.some(option => option.weekday === day))
      || query.halls?.some(hall => !options.halls.includes(hall))
      || query.genres?.some(genre => !genres.includes(genre))) throw new BoothFilterError('筛选项不属于当前活动')
    if (!options.days.length || emptySelection) {
      return { items: [], total: 0, nextOffset: null }
    }
    const group = this.groupExpression(groups)
    const favorites = userId ? this.database.select({
      circleId: userFavorites.circle_id, colour: userFavorites.colour, memo: userFavorites.memo,
      priority: userColourPriorities.priority,
    }).from(userFavorites).innerJoin(users, eq(users.internal_id, userFavorites.user_id))
      .leftJoin(userColourPriorities, and(
        eq(userColourPriorities.user_id, userFavorites.user_id), eq(userColourPriorities.colour, userFavorites.colour),
      ))
      .where(eq(users.id, userId)).as('favorites') : undefined
    const colour = favorites ? sql<string | null>`${favorites.colour}` : sql<null>`null`
    const filters = [eq(booths.event_id, query.eventId)]
    if (query.favoritesOnly) filters.push(isNotNull(colour))
    if (query.search) {
      const matches = [
        circles.circle_name, circles.author_name, circles.genre, circles.tags,
        circles.twitter_number_id, circles.pixiv_id,
      ].map(column => sql`locate(${query.search}, ${column}) > 0`)
      const twitterSearch = query.search.startsWith('@') ? query.search.slice(1) : query.search
      if (twitterSearch) matches.push(sql`locate(${twitterSearch}, ${circles.twitter_id}) > 0`)
      if (favorites) matches.push(sql`locate(${query.search}, ${favorites.memo}) > 0`)
      filters.push(or(...matches)!)
    }
    if (query.days) filters.push(query.days.length ? inArray(booths.weekday, query.days) : sql`false`)
    if (query.halls) filters.push(query.halls.length ? inArray(group, query.halls) : sql`false`)
    if (query.genres) {
      const names = query.genres.filter((genre): genre is string => genre !== null)
      filters.push(or(
        names.length ? inArray(circles.genre, names) : sql`false`,
        query.genres.includes(null) ? isNull(circles.genre) : sql`false`,
      )!)
    }
    if (query.colours) {
      const selected = query.colours.filter((value): value is string => value !== null)
      filters.push(or(
        selected.length ? inArray(colour, selected) : sql`false`,
        query.colours.includes(null) ? isNull(colour) : sql`false`,
      )!)
    }
    const where = and(...filters)
    const ascending = query.direction === 'asc'
    function order(expression: SQL | typeof booths.id, reverse = false) {
      return sql`${expression} ${sql.raw(ascending !== reverse ? 'asc' : 'desc')}`
    }
    const ordering = query.sort === 'colour'
      ? [...colourOrdering(colour, !ascending, favorites ? sql`${favorites.priority}` : sql`null`), ...this.locationOrdering(groups, options.days)]
      : query.sort === 'name'
      ? [order(sql`coalesce(${circles.circle_name_reading}, ${circles.circle_name}) collate utf8mb4_unicode_ci`)]
      : query.sort === 'genre'
        ? [order(sql`case ${sql.join(genres.map((genre, index) =>
          sql`when ${circles.genre} <=> ${genre} then ${index}`), sql` `)} else ${genres.length} end`),
          ...this.locationOrdering(groups, options.days)]
        : this.locationOrdering(groups, options.days, !ascending)
    const rowQuery = this.database.select({
        id: booths.id, event_id: booths.event_id, comiket: booths.comiket,
        circle_name: circles.circle_name, circle_name_reading: circles.circle_name_reading, author_name: circles.author_name,
        weekday: booths.weekday, hall: booths.hall, island_code: booths.island_code,
        booth_number: booths.booth_number, booth_suffix: booths.booth_suffix,
        genre: circles.genre, tags: sql<string | null>`substring(${circles.tags}, 1, 512)`,
        circle_id: booths.circle_id, pixiv_id: circles.pixiv_id, twitter_id: circles.twitter_id,
        images: circles.images,
        colour: favorites ? favorites.colour : sql<null>`null`,
        memo: favorites ? favorites.memo : sql<null>`null`,
      }).from(booths).innerJoin(circles, eq(circles.circle_id, booths.circle_id))
    const totalQuery = this.database.select({ total: count() }).from(booths)
      .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
    const rowsSource = favorites ? rowQuery.leftJoin(favorites, eq(favorites.circleId, booths.circle_id)) : rowQuery
    const totalsSource = favorites && (query.search || query.colours || query.favoritesOnly) ? totalQuery.leftJoin(favorites, eq(favorites.circleId, booths.circle_id)) : totalQuery
    const [rows, totals] = await Promise.all([
      rowsSource.where(where).orderBy(...ordering, query.sort === 'genre' || query.sort === 'colour' ? sql`${booths.id} asc` : order(booths.id)).limit(query.limit).offset(query.offset),
      totalsSource.where(where),
    ])
    const total = totals[0]!.total
    return {
      items: rows.map(row => presentation(row, groups, options.days)), total,
      nextOffset: query.offset + rows.length < total ? query.offset + rows.length : null,
    }
  }

  async detail(id: string, userId?: string) {
    const [row] = await this.database.select(fullBoothColumns).from(booths)
      .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(eq(booths.id, id)).limit(1)
    if (!row) return null
    const [dates, groups, favorites] = await Promise.all([
      this.dates(row.event_id), this.loadGroups(),
      userId ? this.database.select({ memo: userFavorites.memo, colour: userFavorites.colour }).from(userFavorites)
        .innerJoin(users, eq(users.internal_id, userFavorites.user_id))
        .where(and(eq(users.id, userId), eq(userFavorites.circle_id, row.circle_id))).limit(1) : [],
    ])
    return { ...presentation(row, groups, dates.days), memo: favorites[0]?.memo ?? null, colour: favorites[0]?.colour ?? null }
  }

  async editFavorite(id: string, userId: string, patch: { colour?: string | null; memo?: string }) {
    return this.database.transaction(async tx => {
      const [user] = await tx.select({ id: users.internal_id }).from(users).where(eq(users.id, userId)).for('update')
      if (!user) throw new Error('收藏用户不存在')
      const [booth] = await tx.select({ id: booths.id, circleId: booths.circle_id }).from(booths).where(eq(booths.id, id)).limit(1)
      if (!booth) return null
      if (patch.colour) {
        const known = await syncColourPriorities(tx, user.id)
        if (!known.some(entry => entry.colour === patch.colour)) throw new BoothFilterError('请选择已有收藏颜色')
      }
      await tx.insert(userFavorites).values({ user_id: user.id, circle_id: booth.circleId, colour: patch.colour ?? null, memo: patch.memo ?? '' })
        .onDuplicateKeyUpdate({ set: patch })
      const [saved] = await tx.select({ colour: userFavorites.colour, memo: userFavorites.memo }).from(userFavorites)
        .where(and(eq(userFavorites.user_id, user.id), eq(userFavorites.circle_id, booth.circleId)))
      return saved!
    })
  }

  async editLink(id: string, field: 'circle_id' | 'pixiv_id' | 'twitter_id', value: string | null) {
    return this.database.transaction(async tx => {
      const [booth] = await tx.select({ id: booths.id, circleId: booths.circle_id }).from(booths).where(eq(booths.id, id)).for('update')
      if (!booth) return null
      if (field === 'pixiv_id') {
        await tx.update(circles).set({
          pixiv_images_updated_at: sql`if(${circles.pixiv_id} <=> ${value}, ${circles.pixiv_images_updated_at}, null)`,
          pixiv_id: value,
        }).where(eq(circles.circle_id, booth.circleId))
        return { pixiv_id: value }
      }
      if (field === 'twitter_id') {
        await tx.update(circles).set({
          twitter_images_updated_at: sql`if(lower(${circles.twitter_id}) <=> lower(${value}), ${circles.twitter_images_updated_at}, null)`,
          shinagaki_updated_at: sql`if(lower(${circles.twitter_id}) <=> lower(${value}), ${circles.shinagaki_updated_at}, null)`,
          twitter_number_id: sql`if(lower(${circles.twitter_id}) <=> lower(${value}), ${circles.twitter_number_id}, null)`,
          twitter_id: value,
        }).where(eq(circles.circle_id, booth.circleId))
        return { twitter_id: value }
      }
      let nextCircleId = value?.trim() || ''
      if (!nextCircleId) {
        const base = buildVirtualCircleId(id)
        const existing = await tx.select({ circle_id: circles.circle_id }).from(circles)
          .where(sql`${circles.circle_id} like ${`${base}%`}`)
        const taken = new Set(existing.map(row => row.circle_id))
        nextCircleId = buildVirtualCircleId(id, candidate => taken.has(candidate))
      }
      if (nextCircleId === booth.circleId) return { circle_id: nextCircleId }
      const [targetCircle] = await tx.select({ circle_id: circles.circle_id }).from(circles)
        .where(eq(circles.circle_id, nextCircleId)).limit(1)
      if (!targetCircle) {
        const [sourceCircle] = await tx.select().from(circles).where(eq(circles.circle_id, booth.circleId)).limit(1)
        if (!sourceCircle) throw new Error('原社团记录不存在')
        await tx.insert(circles).values({ ...sourceCircle, circle_id: nextCircleId })
      }
      await tx.update(booths).set({ circle_id: nextCircleId }).where(eq(booths.id, id))
      return { circle_id: nextCircleId }
    })
  }

  async mapData(eventId: string, weekday: string) {
    const filter = and(eq(mapGenres.event_id, eventId), eq(mapGenres.weekday, weekday))
    const [mergedRows, vacancyRows, vacancyRegions, genres, genreRegions] = await Promise.all([
      this.database.select({ island: booths.island_code, number: booths.booth_number })
        .from(booths).where(and(eq(booths.event_id, eventId), eq(booths.weekday, weekday), eq(booths.booth_suffix, 'ab'))),
      this.database.select({ island: mapVacancies.island_code, number: mapVacancies.booth_number, suffix: mapVacancies.booth_suffix })
        .from(mapVacancies).where(and(eq(mapVacancies.event_id, eventId), eq(mapVacancies.weekday, weekday))),
      this.database.select({ hallGroup: mapVacancyRegions.hall_group, rectangles: mapVacancyRegions.rectangles })
        .from(mapVacancyRegions).where(and(eq(mapVacancyRegions.event_id, eventId), eq(mapVacancyRegions.weekday, weekday))),
      this.database.select({ key: mapGenres.genre_key, name: mapGenres.genre, code: mapGenres.genre_code,
        color: mapGenres.color, count: mapGenres.circle_count }).from(mapGenres).where(filter).orderBy(mapGenres.genre_key),
      this.database.select({ hallGroup: mapGenreRegions.hall_group, genreKey: mapGenreRegions.genre_key, rectangles: mapGenreRegions.rectangles })
        .from(mapGenreRegions).where(and(eq(mapGenreRegions.event_id, eventId), eq(mapGenreRegions.weekday, weekday))),
    ])
    function group(rows: { island: string; number: string; suffix?: string }[]) {
      const islands = new Map<string, Set<string>>()
      for (const row of rows) {
        const code = row.island.normalize('NFKC')
        const values = islands.get(code) ?? new Set<string>()
        values.add(`${row.number.padStart(2, '0')}${row.suffix ?? ''}`)
        islands.set(code, values)
      }
      return Object.fromEntries([...islands].map(([island, values]) => [island, [...values].sort()]))
    }
    return { merged: group(mergedRows), vacancies: group(vacancyRows), vacancyRegions, genres, genreRegions,
      vacancyReady: vacancyRegions.length > 0, genreReady: genres.length > 0 }
  }

  async mapImages(eventId: string, weekday: string) {
    const [groups, rows] = await Promise.all([
      this.loadGroups(),
      this.database.select({
        id: booths.id, comiket: booths.comiket, images: circles.images, hall: booths.hall,
        island: booths.island_code, number: booths.booth_number, suffix: booths.booth_suffix,
      }).from(booths).innerJoin(circles, eq(circles.circle_id, booths.circle_id))
        .where(and(eq(booths.event_id, eventId), eq(booths.weekday, weekday),
          inArray(booths.booth_suffix, ['a', 'b', 'ab']))).orderBy(booths.id),
    ])
    return rows.map(row => ({
      hallGroup: hallGroup(groups, row.hall, row.island), island: row.island, number: row.number, suffix: row.suffix,
      imageUrls: boothImageNames(row).slice(0, row.suffix === 'ab' ? 2 : 1)
        .map(name => `/api/booths/images/c${row.comiket}/${name}`),
    }))
  }

  async genreLocations(eventId: string, weekday: string, key: string) {
    const [category] = await this.database.select({ name: mapGenres.genre, code: mapGenres.genre_code })
      .from(mapGenres).where(and(eq(mapGenres.event_id, eventId), eq(mapGenres.weekday, weekday),
        sql`binary ${mapGenres.genre_key} = ${key}`)).limit(1)
    if (!category) return null
    const [groups, dates] = await Promise.all([this.loadGroups(), this.dates(eventId)])
    const rows = await this.database.select({
      hall: booths.hall, island: booths.island_code, number: booths.booth_number, suffix: booths.booth_suffix,
    }).from(booths).innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(and(eq(booths.event_id, eventId), eq(booths.weekday, weekday),
        category.name === null ? isNull(circles.genre) : sql`binary ${circles.genre} = ${category.name}`,
        category.code === null ? isNull(circles.genre_code) : sql`binary ${circles.genre_code} = ${category.code}`,
        inArray(booths.booth_suffix, ['a', 'b', 'ab'])))
      .orderBy(...this.locationOrdering(groups, dates.days), booths.id)
    return rows.map(({ hall, ...row }) => ({ ...row, hallGroup: hallGroup(groups, hall, row.island) }))
  }

  async mapFavorites(eventId: string, weekday: string, userId: string) {
    const [groups, rows] = await Promise.all([
      this.loadGroups(),
      this.database.select({
        boothId: booths.id, hall: booths.hall, island: booths.island_code,
        number: booths.booth_number, suffix: booths.booth_suffix, colour: userFavorites.colour,
        genre: circles.genre, genreCode: circles.genre_code,
      }).from(userFavorites)
        .innerJoin(users, eq(users.internal_id, userFavorites.user_id))
        .innerJoin(booths, eq(booths.circle_id, userFavorites.circle_id))
        .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
        .where(and(eq(users.id, userId), eq(booths.event_id, eventId), eq(booths.weekday, weekday), isNotNull(userFavorites.colour)))
        .orderBy(booths.id),
    ])
    return rows.map(({ hall, ...row }) => {
      if (!row.colour || !/^#[\dA-F]{6}$/i.test(row.colour)) throw new Error(`Favorite ${row.boothId} has an invalid colour`)
      return { ...row, colour: row.colour, hallGroup: hallGroup(groups, hall, row.island) }
    })
  }

  async atLocation(query: { eventId: string; weekday: string; hallGroup: string; island: string; number: string; suffix: 'a' | 'b' }) {
    const [options, groups] = await Promise.all([this.days(query.eventId), this.loadGroups()])
    if (!options?.event) return null
    if (!options.days.some(day => day.weekday === query.weekday) || !/^[東西南北]\d+$/.test(query.hallGroup)) {
      throw new BoothFilterError('地图日期或场馆无效')
    }
    if (hallGroup(groups, query.hallGroup[0]!, query.island) !== query.hallGroup) throw new BoothFilterError('地图位置不属于当前场馆')
    const rows = await this.database.select(fullBoothColumns).from(booths)
      .innerJoin(circles, eq(circles.circle_id, booths.circle_id))
      .where(and(
        eq(booths.event_id, query.eventId), eq(booths.weekday, query.weekday), eq(booths.hall, query.hallGroup[0]!),
        eq(booths.island_code, query.island.normalize('NFKC')),
        sql`binary ${booths.island_code} = ${query.island.normalize('NFKC')}`,
        eq(booths.booth_number, query.number.padStart(2, '0')),
        inArray(booths.booth_suffix, [query.suffix, 'ab']),
      )).orderBy(booths.id)
    const vacancies = rows.length ? [] : await this.database.select().from(mapVacancies).where(and(
      eq(mapVacancies.event_id, query.eventId), eq(mapVacancies.weekday, query.weekday),
      eq(mapVacancies.hall_group, query.hallGroup), sql`binary ${mapVacancies.island_code} = ${query.island.normalize('NFKC')}`,
      eq(mapVacancies.booth_number, query.number.padStart(2, '0')), eq(mapVacancies.booth_suffix, query.suffix),
    ))
    return { circles: rows.map(row => presentation(row, groups, options.days)), vacancy: vacancies[0] ?? null }
  }
}

export type BoothStore = Pick<MysqlBoothRepository, 'statistics' | 'options' | 'days' | 'list' | 'detail' | 'atLocation' | 'mapData' | 'mapImages' | 'mapFavorites' | 'genreLocations' | 'editFavorite' | 'editLink'>
