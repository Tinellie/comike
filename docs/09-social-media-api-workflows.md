# 09. 社交媒体接口与功能流程

本文按“**为了什么 → 请求什么 → 怎么处理结果**”说明当前实现，不讨论底层协议。这里的 Twitter 指代码中仍以 `twitter` 命名的 X 平台。

> **先区分两类接口：** `/api/...` 是 Comike 自己提供给浏览器的接口；Pixiv 和 X 的接口是 Comike 后端向外请求的数据来源。示例中的用户、作品和数字 ID 均为虚构。

## 1. 上游接口总览

| 平台 | 接口或操作 | 目的 | 用于哪些功能 |
| --- | --- | --- | --- |
| Pixiv | `POST https://oauth.secure.pixiv.net/auth/token` | 使用 refresh token 获取或更新访问凭据。 | Pixiv App API 访问 |
| Pixiv | `GET https://app-api.pixiv.net/v1/user/illusts`，`user_id` + `type=illust` 或 `type=manga` | 分别读取画师的插画与漫画作品列表。 | Pixiv 画廊、图片批量采集 |
| Pixiv | `GET https://app-api.pixiv.net/v1/illust/detail?illust_id=...` | 查询指定作品详情，确认作品和作者，取得图片地址。 | 大图预览；单图读取路径 |
| Pixiv | `GET https://www.pixiv.net/ajax/user/{pixivId}?full=1` | 获取画师公开资料中的 `social.twitter.url`。 | 补全社团 Twitter 用户名 |
| Pixiv | 请求 App API 返回的 `*.pximg.net` 图片地址 | 获取 `square_medium` 缩略图或 `large` 大图。 | 画廊图片和大图预览 |
| X / Twitter | Rettiwt `user.details(username)` | 用用户名查数字用户 ID，也可取得关注总数。 | Twitter 画廊、品书、关注导入 |
| X / Twitter | Rettiwt `user.media(id, count, cursor)` | 读取用户的媒体时间线。 | Twitter 画廊、图片批量采集 |
| X / Twitter | TwitterAPI.io `GET /twitter/tweet/advanced_search` & `GET /oapi/my/info` | 按作者、时间段、关键词搜索原创带图品书推文，并同步 Credit 余量与调用日志。 | 品书检测、Dashboard 统计 |
| X / Twitter | Rettiwt `user.following(id, count, cursor)` | 读取该用户关注的账号。 | 导入 Twitter 关注 |
| X / Twitter | 请求 `https://pbs.twimg.com/...` 图片地址 | 读取媒体缩略图或较大尺寸图片。 | Twitter 画廊、大图和品书 |

Rettiwt 的 X 请求由依赖库封装；本项目直接调用的是表中的方法，而非在项目代码中固定写死某个 X GraphQL URL。接口名称、访问权限和上游行为可能变化。实现入口：[Pixiv 数据源](../server/src/social/pixiv/appSource.ts)、[Twitter 数据源](../server/src/social/twitter/source.ts)。

## 2. Pixiv 作品画廊

### 用户看到什么

社团详情展示 Pixiv 作品缩略图。未登录时可看已有本地图片；登录后打开详情，会先显示本地结果，再检查实时列表。也可对自己的收藏发起批量“刷新”或“补全”。

### 每一步做什么

1. **找到画师**：根据社团 ID 读取 `booths.pixiv_id`，例如 `11001`。没有 ID 就没有可查的画师。
2. **取得最新列表**：调用 `/v1/user/illusts` 两次，分别查询插画 `illust` 和漫画 `manga`；需要时继续翻页。合并去重后按作品 ID 从大到小取最多 **10 件**。
3. **决定是否重新请求**：图片列表会保存在 `social_image_lists`，通常在 **10 分钟**内复用；缓存过期才再次查上游。因此“刷新”并不保证绕过新鲜列表缓存。
4. **准备缩略图**：从作品列表得到 `square_medium` 地址。本地有对应图片就复用；没有时请求 `pximg.net` 并保存。索引写入 `images_pixiv`，批量完成时更新 `booths.pixiv_images_updated_at`。
5. **用户打开大图**：站内大图预览查询 `/v1/illust/detail`，确认该作品属于当前画师，再请求返回的 `large` 图片。

例如画师 `11001` 的两个作品是 `201`、`200`：若本地已有 `200.jpg`，就复用它，只需要为 `201` 获取缺少的图片。Live 画廊在返回列表时可先给缺图提供临时链接；浏览器请求该链接后，服务端会下载图片并尝试后台保存，**并非完全不落盘**。

批量任务只处理当前用户有颜色的收藏；`missing` 按 `pixiv_images_updated_at` 为空筛选，`refresh` 则选择有 Pixiv ID 的全部此类收藏。二者处理选中画师时都使用上述列表缓存。

## 3. Twitter 媒体画廊

### 每一步做什么

1. **确认账户**：读取社团的 `twitter_id`；如果没有数字 ID，调用 Rettiwt `user.details(username)`，把返回 ID 保存为 `twitter_number_id`。
2. **寻找媒体**：调用 `user.media(id, 20, cursor)` 分页，筛掉非该作者的推文和转推，按发布时间、新旧推文和媒体顺序整理，最多保留 **10 张**。
3. **复用或更新清单**：`social_image_lists` 的 `twitter` 清单通常在 **10 分钟**内复用。
4. **展示图片**：有本地文件则使用本地缩略图；缺少时请求 `pbs.twimg.com` 的 `thumb` 版本。图片信息记录在 `images_twitter`，包括媒体 ID、推文 ID、发布时间和附件序号。
5. **大图预览**：对当前清单中的图片请求 `pbs.twimg.com` 的 `large` 版本。

**例子：**`@circle_a` 的数字 ID 是 `1450001`；最新推文 `301` 有两张图 `701`、`702`。画廊显示两张，索引中的两条记录都指向推文 `301`，附件顺序不同。

批量任务同样只处理当前用户有颜色且有 Twitter 用户名的收藏。`missing` 根据 `twitter_images_updated_at` 是否为空筛选；`refresh` 处理全部符合条件的收藏。使用数字 ID 组织缓存，但不能据此假定平台账号永远不变或接口永远可用。

## 4. 从 Pixiv 资料补全 Twitter 用户名

**目的：**社团有 Pixiv ID、却没有 Twitter 用户名时，尝试从画师公开资料中找到链接。

1. 浏览器提交需要检查的社团 ID；每次最多 **40 个**。
2. 服务端筛选出 Pixiv ID 非空、Twitter 用户名为空的社团，按 Pixiv ID 分组，避免同一个画师重复查询。
3. 请求 `GET https://www.pixiv.net/ajax/user/{pixivId}?full=1`，读取 `body.social.twitter.url`。
4. 如是有效的 Twitter/X 用户主页链接，提取用户名，写回仍符合条件的社团；同时清除旧 Twitter 数字 ID 和图片更新时间。
5. 如公开资料确认没有 Twitter 项，记录 `pixiv_twitter_absences`，`source=web`。下次候选筛选会跳过此类记录。旧的 `source=app` 记录不会阻止重试；接口错误也不等同于确认没有账号。

例如 `90002 → Pixiv 11002 → https://x.com/circle_b`，最终填入 `twitter_id=circle_b`；如果 Pixiv 资料里根本没有公开 Twitter 项，则只记缺席，不凭空猜测用户名。

## 5. 品书（お品書き）检测

品书用于查看社团发布的商品或价格清单。**仅当前用户已收藏（颜色非空）的社团可读取和刷新品书**。

### 如何寻找

1. 用社团 Twitter 用户名查找或复用数字 ID；需要查询时使用 `user.details`。
2. 根据选择的时间段，通过底层 `TwitterToolkit` 调用 TwitterAPI.io `GET /twitter/tweet/advanced_search`（`from:<username> (お品書き OR 品書き OR お品書 OR 品書) filter:media -filter:retweets -filter:replies since_time:... until_time:...`，`queryType=Latest`）搜索该作者的原创带图品书推文；调用方传入本次操作概要写入 `twitterapi_io_logs`，调用结束后同步更新 `global_settings` 中的 Credit 余量，并在本地二次校验作者、非转推、非回复、时间范围与照片媒体。
3. 从新到旧找正文包含 **`品書`**、并含照片的第一条推文，取这条推文的照片。不是搜索全平台，也不是汇总所有历史品书。
4. 请求 `pbs.twimg.com` 的 `large` 版本，保存到 `storage/shinagaki/{数字ID}/`；清单写入 `social_image_lists`，同时保留原推文 ID 供跳转。
5. 如新候选比现有缓存中的候选更旧，或本次没有新候选，则保留已有结果，避免上游漏返回导致倒退。

### 两个固定时间段

| 代码中的周期 | 日本时间范围（左闭右开） | 清单 provider | 使用方式 |
| --- | --- | --- | --- |
| `c108` | 2026-02-16 00:00 ～ 2026-08-17 00:00 | `shinagaki-v2`；读取兼容旧 `shinagaki` | 历史活动，检测后记入 `shinagaki_history_checks`；结果显示 `C108` 徽标。 |
| `latest` | 2026-10-01 00:00 ～ 2027-01-01 00:00 | `shinagaki-new` | 最新活动，检测时间记录在 `booths.shinagaki_updated_at`，距上次检测超过 1 小时才重检。 |

上面是当前代码写死的时间范围，不会随届数自动滚动。两个周期相互独立判断跳过：任意周期已有品书时跳过检测；`latest` 距 `booths.shinagaki_updated_at` 不足 1 小时跳过；历史活动在 `shinagaki_history_checks` 中有记录即永久跳过，直至用户点击“清除历史品书”删除爬取记录。

**例子：**`@circle_a` 在某周期内有三条候选：最新一条无 `品書`，第二条文字含 `お品書き` 且有两张照片，第三条也含 `品書`。结果选择第二条的两张照片，不合并第三条。

## 6. Twitter 关注导入收藏

1. 用户输入自己的 Twitter 用户名；服务端调用 `user.details(username)` 得到数字 ID 与关注总数。
2. 调用 `user.following(id, 100, cursor)` 分页获取关注账号，按用户名去重、统一小写。
3. 用得到的用户名匹配 `booths.twitter_id`，而不是按 Pixiv ID 或推文内容匹配。
4. 已有颜色的收藏保留；未有颜色的匹配项设为灰色 `#808080`。已有无色记录的备注保留，新记录的备注为空。
5. 报告新增数量。关注列表读取数量与公开总数不一致时，代码会记录警告并使用已读取的账号；分页错误或超时等失败则不会进入保存步骤。

例如关注了 `circle_a`、`circle_b` 和 `news`，本地只有前两个社团，且 `circle_a` 已是红色收藏：导入后保留红色，为 `circle_b` 设置灰色，忽略 `news`。

## 7. Comike 站内接口速查

以下是浏览器请求的接口，**不是**第三方接口；读取权限和登录要求由后端路由控制。

| 接口 | 作用 |
| --- | --- |
| `GET /api/social/{pixiv|twitter}/booths/{boothId}` | 获取本地画廊和缺图状态。 |
| `GET /api/social/{pixiv|twitter}/live/booths/{boothId}` | 登录后检查最新清单并返回画廊；缺图可使用临时链接。 |
| `GET /api/social/{pixiv|twitter}/live/images/{token}` | 使用临时链接获取缺少的缩略图，下载后尝试缓存。 |
| `GET /api/social/{pixiv|twitter}/images/{artistId}/{filename}` | 读取已保存的图片。 |
| `GET /api/social/{pixiv|twitter}/preview/{boothId}/{imageId}` | 登录后读取当前作品的大图预览。 |
| `POST /api/social/{pixiv|twitter}/start`、`GET .../status` | 启动、查询收藏图片批量任务；请求体 `mode` 为 `refresh` 或 `missing`。 |
| `POST /api/booths/twitter-completion/start`、`GET /api/booths/twitter-completion/status/{jobId}` | 启动和查看 Pixiv → Twitter 补全。 |
| `GET /api/social/twitter/shinagaki/booths/{boothId}` | 读取该收藏社团已有品书。 |
| `POST /api/social/twitter/shinagaki/booths/{boothId}` | 刷新该社团的两个品书周期。 |
| `POST /api/social/twitter/shinagaki/start`、`GET .../status`、`GET .../indicators`、`POST .../history/clear` | 批量爬取品书、查看进度、获取收藏品书标记及清除历史品书爬取记录。 |
| `GET /api/social/twitter/shinagaki/images/{artistId}/{filename}` | 读取已保存品书图片，需登录。 |
| `POST /api/import/twitter/start`、`GET /api/import/twitter/status` | 启动、查询 Twitter 关注导入。 |

各接口的完整参数校验与错误返回见 [Pixiv 路由](../server/src/social/pixiv/routes.ts)、[Twitter 路由](../server/src/social/twitter/routes.ts)、[补全路由](../server/src/social/pixiv/twitterCompletionRoutes.ts) 和 [导入路由](../server/src/favorites/routes.ts)。

## 8. 配置与失败时的结果

- Pixiv 作品访问需要 `PIXIV_ACCESS_TOKEN`，或 refresh token 与对应 client ID、client secret；可配置 `PIXIV_PROXY_URL`。公开资料补全使用 Pixiv 网页资料接口。
- Twitter 采集需要至少一个账户 Key，可从环境变量初始化或在管理员 Dashboard 配置；可单独配置 `TWITTER_PROXY_URL`。账户和用户额度见 [账号与限流说明](./01-architecture-and-auth.md)。不要将这些凭据写进文档或提交到仓库。
- 认证失败、限流、网络或接口变化不等于“画师没有作品/没有账号”。Pixiv 遇到 429 会等待后重试；对不完整或不可见的作品列表，代码会报错而不是当成正常的空列表覆盖缓存。
- 数据库表的逐项字段见 [06-database-schema.md](./06-database-schema.md)，文件保存位置见 [08-static-assets.md](./08-static-assets.md)。
