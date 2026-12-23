import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'
import { checkDatabase, pool } from './db/index.js'
import { regeneratePreview } from './regeneratePreview.js'
import { resolve } from 'node:path'
import { RemoteLogin } from './crawler/login.js'
import { CrawlerService } from './crawler/service.js'
import { MysqlJobRepository } from './crawler/repository.js'
import { initializeDatabase } from './db/initialize.js'
import { createHallGroupsLoader } from './booths/catalog.js'
import { MysqlBoothRepository } from './booths/repository.js'
import { reconcileMapVacancies } from './booths/reconcile.js'
import { organizeMapGenres } from './booths/genres.js'
import { MapOrganization } from './booths/organization.js'
import { MysqlAuthStore } from './auth/repository.js'
import { FavoritesService } from './favorites/service.js'
import { MysqlFavoritesStore } from './favorites/repository.js'
import { TwitterFavoritesService } from './favorites/twitter.js'
import { favoritesUrl } from './favorites/parser.js'
import { MysqlColourStore } from './colours/repository.js'
import { MysqlMapRouteStore } from './mapRoutes/repository.js'
import { MysqlPlanRepository } from './plans/repository.js'
import { MysqlPixivStore } from './social/pixiv/repository.js'
import { PixivAppSource, pixivAppOptions } from './social/pixiv/appSource.js'
import { TwitterCompletionService } from './social/pixiv/twitterCompletion.js'
import { PixivStorage } from './social/pixiv/storage.js'
import { PixivService } from './social/pixiv/service.js'
import { MysqlTwitterStore } from './social/twitter/repository.js'
import { RettiwtSource } from './social/twitter/source.js'
import { TwitterService } from './social/twitter/service.js'
import { ShinagakiService } from './social/twitter/shinagaki.js'
import { MysqlImageListStore } from './social/imageLists.js'
import { GenreService, MysqlGenreStore } from './genres/service.js'
import { TextService } from './boothTranslations/service.js'
import { MysqlTextStore } from './boothTranslations/repository.js'
import { GenreIconService } from './genreIcons/service.js'
import { ActivityLog } from './activity.js'
import { MysqlGlobalSettingsStore } from './globalSettings.js'
import { TwitterAccountPool } from './social/twitter/accounts.js'
import { MysqlTwitterApiIoLogStore } from './social/twitter/apiIoLogs.js'
import { TwitterToolkit } from './social/twitter/toolkit.js'
import { MysqlEventStore } from './events/repository.js'
import { DeepSeekShinagakiClassifier } from './social/twitter/shinagakiClassifier.js'
import { CorporateMapService } from './corporateMap/service.js'
import { CorporateBoothCrawlerService } from './corporateBooths/service.js'
import { MysqlCorporateBoothRepository } from './corporateBooths/repository.js'

const port = Number(process.env.PORT ?? 24674)
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535')
}

if (!pool) {
  console.warn('DATABASE_URL is not configured; database access is disabled')
}

const clientDirectory = fileURLToPath(new URL('../../client/dist/', import.meta.url))
const recognitionDirectory = fileURLToPath(
  new URL('../../tools/booth-recognition/output/official-map/', import.meta.url),
)
const osmFile = fileURLToPath(new URL('../../ref/osm-map.osm', import.meta.url))
const hallTransformsFile = fileURLToPath(new URL('../../ref/hall-transforms.json', import.meta.url))
const hallEditorOrigin = process.env.HALL_EDITOR_ORIGIN ?? 'http://localhost:24673'
const projectRoot = fileURLToPath(new URL('../../', import.meta.url))
const mediaRoot = resolve(projectRoot, process.env.MEDIA_ROOT ?? 'storage')
const loadHallGroups = createHallGroupsLoader(resolve(recognitionDirectory, 'final.json'))
const boothStore = new MysqlBoothRepository(loadHallGroups)
const planStore = new MysqlPlanRepository(loadHallGroups)
const privateRoot = resolve(projectRoot, process.env.CRAWLER_STATE_DIR ?? '.local/crawler')
const globalSettings = pool ? new MysqlGlobalSettingsStore() : undefined
const activity = new ActivityLog(resolve(privateRoot, 'activity'), globalSettings)
void activity.syncFromStore().catch(error => {
  console.warn('Activity log setting sync failed:', error instanceof Error ? error.message : error)
})
const crawler = new CrawlerService(
  new RemoteLogin(resolve(privateRoot, 'auth.json')),
  new MysqlJobRepository(),
  resolve(projectRoot, process.env.MEDIA_ROOT ?? 'storage'),
  resolve(privateRoot, 'work'),
  undefined,
  async eventId => {
    const file = resolve(recognitionDirectory, 'final.json')
    await reconcileMapVacancies(file, eventId)
    await organizeMapGenres(file, eventId)
  },
  new MapOrganization(resolve(recognitionDirectory, 'final.json')),
)
const favorites = new FavoritesService(new MysqlFavoritesStore(),
  () => new RemoteLogin(undefined, undefined, favoritesUrl, 'table.t-user-favorites'))
const pixivSource = new PixivAppSource(pixivAppOptions())
const twitterCompletion = new TwitterCompletionService(boothStore, pixivSource)
const pixiv = new PixivService(new MysqlPixivStore(), pixivSource,
  new PixivStorage(resolve(projectRoot, process.env.MEDIA_ROOT ?? 'storage')))
const twitterAccounts = new TwitterAccountPool(pool, privateRoot,
  [process.env.TWITTER_API_KEY, process.env.TWITTER_API_KEY2, process.env.TWITTER_API_KEY3])
const twitterToolkit = new TwitterToolkit({
  accounts: twitterAccounts,
  proxyUrl: process.env.TWITTER_PROXY_URL,
  twitterApiIoKey: process.env.TWITTERAPI_IO_KEY,
  tweetApiKey: process.env.TWEET_API_KEY,
  getXApiKey: process.env.GET_X_API_KEY,
  globalSettings,
  apiIoLogs: pool ? new MysqlTwitterApiIoLogStore() : undefined,
})
void twitterToolkit.initializeTwitterApiIoCredits().catch(error => {
  console.warn('TwitterAPI.io startup credit sync failed:', error instanceof Error ? error.message : error)
})
const eventStore = pool ? new MysqlEventStore() : undefined
const shinagakiClassifier = eventStore && process.env.DEEPSEEK_API_KEY
  ? new DeepSeekShinagakiClassifier(eventStore, process.env.DEEPSEEK_API_KEY)
  : undefined
const twitterStore = new MysqlTwitterStore()
const twitterSource = new RettiwtSource({ toolkit: twitterToolkit })
const twitter = new TwitterService(twitterStore, twitterSource,
  new PixivStorage(resolve(projectRoot, process.env.MEDIA_ROOT ?? 'storage'), 'twitter'), undefined, undefined,
  new ShinagakiService(twitterStore, twitterSource, new PixivStorage(mediaRoot, 'shinagaki'), new MysqlImageListStore(), undefined, eventStore, shinagakiClassifier))
const twitterFavorites = new TwitterFavoritesService(new MysqlFavoritesStore(), new RettiwtSource({ toolkit: twitterToolkit }))
const corporateMap = new CorporateMapService(mediaRoot, privateRoot)
const corporateBooths = new CorporateBoothCrawlerService(new MysqlCorporateBoothRepository(), mediaRoot, privateRoot)
const app = createApp({
  activity, twitterAccounts, twitterToolkit, corporateMap, corporateBooths,
  genreIcons: new GenreIconService(boothStore, mediaRoot),
  boothTranslations: new TextService(new MysqlTextStore(pool), process.env.DEEPSEEK_API_KEY),
  genres: new GenreService(new MysqlGenreStore(pool), process.env.DEEPSEEK_API_KEY),
  pixiv, twitter, twitterCompletion,
  colourStore: new MysqlColourStore(),
  mapRouteStore: new MysqlMapRouteStore(),
  planStore,
  favorites, twitterFavorites,
  authStore: new MysqlAuthStore(),
  secureCookie: process.env.NODE_ENV === 'production' || process.env.AUTH_COOKIE_SECURE === 'true',
  trustProxy: process.env.TRUST_PROXY === 'true',
  checkDatabase, clientDirectory, recognitionDirectory, osmFile, hallTransformsFile, hallEditorOrigin,
  ...(process.env.OCR_ENABLED !== 'false' ? {
    regeneratePreview: () => regeneratePreview(fileURLToPath(new URL('../../', import.meta.url)), recognitionDirectory),
  } : {}),
  crawler,
  boothStore, mediaRoot,
  initializeDatabase: async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured')
    await initializeDatabase(process.env.DATABASE_URL)
  },
})
const server = app.listen(port, () => {
  console.info(`Server listening on http://localhost:${port}`)
})

server.on('error', (error) => {
  console.error('Server failed:', error)
  process.exit(1)
})

function shutdown() {
  const timeout = setTimeout(() => {
    console.error('Server shutdown timed out')
    process.exit(1)
  }, 60_000)
  timeout.unref()

  void (async () => {
    await Promise.all([crawler.close(), corporateMap.close(), corporateBooths.close(), favorites.close(), twitterFavorites.close(), pixiv.close(), twitter.close(), twitterCompletion.close(), twitterToolkit.close()])
    await new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve())
    })
    activity.flush()
    await pool?.end()
    clearTimeout(timeout)
  })().catch((error: unknown) => {
    console.error('Server shutdown failed:', error)
    process.exitCode = 1
  })
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
