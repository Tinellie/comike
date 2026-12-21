# 03. 社交媒图、Twitter 补全与品书（お品書き）

> 📌 本篇说明：Comike 如何把社团的 Pixiv 作品、Twitter 媒体图、缺失的 Twitter 账号和 Comiket 专项“品书（お品書き）”采集并展示给用户，以及背后的数据源、缓存失效与防重复请求机制。

---

## 1. 功能全景对比

| 子模块 | 用户看到的画面 | 谁能查看 / 谁能触发 | 存储位置 |
| :--- | :--- | :--- | :--- |
| **Pixiv 作品画廊** | 社团详情里的最新插画/漫画缩略图，可点开原帖 | 缓存图：公开；批量抓图 & Live 预览：登录用户 | `images_pixiv` + `storage/pixiv/{pixiv_id}/` |
| **Twitter 媒体画廊** | 社团详情里的最新推文配图，附原推链接 | 缓存图：公开；批量抓图 & Live 预览：登录用户 | `images_twitter` + `storage/twitter/{twitter_number_id}/` |
| **Twitter 账号补全** | 首页自动把“有 Pixiv 但缺 Twitter”的社团补上 Twitter 链接 | 仅登录用户可触发（单次最多 40 个社团） | 回写 `booths.twitter_id`，缺失记入 `pixiv_twitter_absences` |
| **品书（お品書き）** | 仅已收藏社团显示品书标签与图片，支持最新期 + `C108` 往期徽标 | 仅登录用户且**仅限本人已收藏社团** | `social_image_lists` + `storage/shinagaki/{twitter_number_id}/` |

---

## 2. Pixiv 作品画廊（缓存模式 vs 实时预览）

### 2.1 用户角度能做什么

- **查看本地缓存图**：打开社团详情（如 `90001 青空工房`，`pixiv_id = 11001`），直接加载服务端已经下载好的作品图，无需客户端翻墙或登录 Pixiv。
- **批量下载任务**（顶部 `PixivMenu`）：
  - `missing` 模式：处理当前用户已收藏、Pixiv 图片更新时间为空的社团。
  - `refresh` 模式：处理当前用户所有有 Pixiv ID 的已收藏社团；近期的作品列表仍可能复用缓存。
- **Live 实时预览**：登录用户打开社团详情时，服务端检查作品列表并提供图片；缺少的图片在请求后会尝试保存到本地。

### 2.2 背后运作机理

1. **数据源（`server/src/social/pixiv/appSource.ts`）**：
   - 使用 Pixiv App API（配合 `PIXIV_ACCESS_TOKEN` / `PIXIV_REFRESH_TOKEN` 和可选 `PIXIV_PROXY_URL`），分别请求作者的 `type=illust` 与 `type=manga` 作品分页，按作品 ID 倒序合并取最新一批（`PIXIV_IMAGE_LIMIT`）。
   - 如果接口返回 `is_visible === false`（例如账号未开启 R-18 显示），服务端会主动报错中止，**拒绝把残缺列表覆盖已有缓存**。
2. **数据与文件落地**：
   - 图片元数据写入 `images_pixiv (image_id, pixiv_id)`。
   - 新下载的图片文件例如 `storage/pixiv/11001/123456789.jpg`；读取时也兼容部分带 `_p0` 的旧文件名（通过 `GET /api/social/pixiv/images/:pixivId/:name` 提供）。
   - 同步更新 `booths.pixiv_images_updated_at`。
3. **管理员修改 `pixiv_id` 时的缓存失效**：
   - 在 `server/src/db/schema.ts` 中，`pixiv_images_updated_at` 故意排在 `pixiv_id` 之前。修改社团的 `pixiv_id` 时会同步把 `pixiv_images_updated_at` 置空，避免把旧画师的更新时间误当成新画师的。
4. **Live 实时预览的临时 Token**：
   - `GET /api/social/pixiv/live/booths/:id` 对缺少本地文件的图片提供签名临时链接。链接的载荷包含图片地址，不应将它视为隐藏地址的机制。
   - 浏览器再请求 `GET /api/social/pixiv/live/images/:token`，由服务端带上正确请求头代为下载并透传给浏览器。

---

## 3. 从 Pixiv 反查补全 Twitter 账号（Twitter Completion）

很多社团在 Circle.ms 上只填了 Pixiv ID，没填 Twitter ID（例如迷你数据集里的 `90002 星屑茶房`：`pixiv_id = 11002`，`twitter_id = null`）。

### 3.1 用户角度能做什么

浏览首页列表时，前端 `useTwitterCompletion` 会自动收集当前页中“有 Pixiv ID 但没有 Twitter ID”的社团 ID（每批最多 **40 个**），向后端提交补全任务；补全完成后页面自动刷新显示新补上的 Twitter 图标与链接。

### 3.2 背后运作机理（`server/src/social/pixiv/twitterCompletion.ts`）

```mermaid
flowchart TD
    A["前端提交 boothIds = ['90002']"] --> B["查询候选社团\n条件: pixiv_id 非空 AND twitter_id 为空\nAND 不在 pixiv_twitter_absences(source='web')"]
    B --> C["按 pixiv_id 去重分组\n(避免同一画师多个摊位重复请求)"]
    C --> D["请求 Pixiv 公开网页 JSON\nhttps://www.pixiv.net/ajax/user/11002?full=1"]
    D --> E{"body.social.twitter.url\n是否有效?"}
    E -- "有: https://x.com/hoshikuzu_tea" --> F["事务更新 booths:\ntwitter_id = 'hoshikuzu_tea'\ntwitter_number_id = NULL\ntwitter_images_updated_at = NULL"]
    E -- "无 twitter 字段" --> G["写入 pixiv_twitter_absences\n(pixiv_id='11002', source='web', checked_at=NOW)"]
```

> ⚠️ **关键设计细节（为什么要区分 `source = 'web'`）**：
> - Pixiv App API 返回的用户资料里，Twitter 字段经常是空的，**不能证明画师真的没绑 Twitter**。
> - 只有访问 Pixiv 公开网页接口 `/ajax/user/{pixivId}?full=1` 并确认 `body.social.twitter` 确实不存在后，才写入 `source = 'web'` 的缺席记录。
> - 下次筛选候选社团时，数据库 `LEFT JOIN pixiv_twitter_absences ON ... AND source = 'web'`，**只有 `source = 'web'` 的记录才会抑制重试**；历史上 `source = 'app'` 的记录不会阻止补全重试。

---

## 4. Twitter 媒体画廊

### 4.1 背后运作机理

1. **数据源（`server/src/social/twitter/source.ts`）**：
   - 基于 `rettiwt-api`（仓库在 `patches/rettiwt-api+7.2.0.patch` 中打了补丁，由 `npm install` 的 `postinstall` 自动应用），通过账户池使用最多三个 Key 与可选 `TWITTER_PROXY_URL`；额度和轮换见 [账号与限流说明](./01-architecture-and-auth.md)。
2. **用户名 → 不可变数字 ID 解析**：
   - Twitter 用户名（`@aozora_kobo`）可能改名，系统同时记录数字 ID（`twitter_number_id`，如 `"1450000000000000001"`）以关联账户和图片。
   - 抓图前会先解析并把 `twitter_number_id` 存回 `booths` 表；本地图片目录 `storage/twitter/{twitter_number_id}/` 和数据库表 `images_twitter` 全部以数字 ID 归档。
3. **媒体记录入库**：
   - 每张图写入 `images_twitter (image_id, twitter_number_id, tweet_id, tweet_created_at, media_index)`，前端借此拼接原推链接 `https://x.com/{username}/status/{tweet_id}`。

---

## 5. 品书（お品書き / Shinagaki）专项采集

Comiket 开场前几天，画师都会在 Twitter 发布带有“お品書き（菜单/价格表）”的图片。这部分信息价值最高，系统为此做了单独的采集与展示通道。

### 5.1 用户角度能做什么

- 在社团列表、详情页和地图悬停/详情中，**已收藏且已检出有品书的社团**会显示品书指示标记。
- 可以点击**爬取品书**（`ShinagakiBatchButton`）批量爬取已收藏社团的最新与历史品书，或点击旁边的**清除历史品书**清空历史活动检测记录以便重爬；打开单个社团详情时会先读取已有结果，再按跳过规则刷新两个周期。
- 批量进度可全屏展开查看社团名称、图片、Twitter 链接及各项结果或错误说明，也可取消任务；已完成的结果保留，与详情页共享的抓取不会因批量任务取消而中断。
- TweetAPI 明确报告目标账号封禁或不可用时，仅该社团标记失败并继续处理；认证、配额或权限等全局访问错误仍会中止任务。
- 品书画廊会按时间倒序展示**本期最新品书**与**往期参考品书**（往期会贴上 `C108` 徽标，方便对比画师往届定价和出本风格）。

### 5.2 背后运作机理（`server/src/social/twitter/shinagaki.ts`）

1. **权限边界**：每次读取或刷新品书，都会先校验 `store.isFavorite(userId, boothId)`；未收藏的社团直接返回 `403 仅可采集已收藏社团的品书`，避免无节制消耗 Twitter API 配额。
2. **双周期缓存与自动跳过规则**：
   | 周期 (`period`) | 表内 `provider` 标识 | 自动跳过与记录机制 |
   | :--- | :--- | :--- |
   | `latest` | `shinagaki-new` | 当前届最新品书；已有品书时直接跳过；否则检查 `booths.shinagaki_updated_at`，距离上次检测未满 **1 小时**跳过，超过 1 小时才重新检测 |
   | `c108` | `shinagaki-v2`（兼容旧键 `shinagaki`） | 历史活动品书；已有品书或在 `shinagaki_history_checks` 表中有检测记录时直接跳过，不再重复检测；点击“清除历史品书”会删除当前用户收藏社团的 `shinagaki_history_checks` 记录以允许重爬 |
   两个周期相互独立判断，不会因为其中一个周期未检测过而重新检测另一个周期。
3. **防数据倒退保护**：
   - 如果新拉取到的最新一条品书推文，其发布时间 `publishedAt`（或相同时间下的 `tweetId`）比缓存里已有的第一条更早，或者没有找到新候选，系统会保留旧缓存而不是覆写。
4. **缩小示例**：
   - 假设 `alice` 收藏了 `90001 青空工房`（`twitter_number_id = "1450000000000000001"`）。
   - 刷新后，系统在 `social_image_lists` 写入两条记录：
     - `(provider="shinagaki-new", artist_id="1450000000000000001")` → 包含 1 张本期品书图 `1980001.jpg`
     - `(provider="shinagaki-v2", artist_id="1450000000000000001")` → 包含 1 张 C108 往期品书图 `1820001.jpg`
   - 图片落盘到 `storage/shinagaki/1450000000000000001/`，前端画廊返回 2 张图，其中第 2 张带 `badge: "C108"`。
