# 06. 全量数据表结构说明（22 张表）

> 📌 本篇对应源码：[server/src/db/schema.ts](../server/src/db/schema.ts)（MySQL 8.4 + Drizzle ORM，字符集统一 `utf8mb4` / `utf8mb4_unicode_ci`）。
>
> 全库共 **22 张表**，按业务域划分为 **7 大类**；每张表附有字段清单、索引说明和基于 [README.md](./README.md) 迷你数据集的示例行。示例均为虚构；部分哈希值使用占位或缩写，不表示实际计算结果。

---

## 🗺️ 数据表分组总览

| 业务域 | 包含数据表 | 数量 |
| :--- | :--- | :---: |
| 🔐 **一、用户与会话** | `users`、`sessions` | 2 |
| ⭐ **二、个人收藏与路线** | `user_favorites`、`user_colour_priorities`、`user_map_routes` | 3 |
| 🎪 **三、社团目录与爬虫** | `booths`、`crawl_jobs`、`circle_list_cache` | 3 |
| 🖼️ **四、社交媒图与品书** | `images_pixiv`、`pixiv_twitter_absences`、`social_image_lists`、`images_twitter` | 4 |
| 🗺️ **五、地图空位与分区** | `map_vacancies`、`map_vacancy_regions`、`map_genres`、`map_genre_regions` | 4 |
| 🌐 **六、AI 翻译缓存** | `genre_translations`、`booth_text_translations` | 2 |
| ⏱️ **七、访问与注册限制** | `twitter_accounts`、`twitter_user_usage`、`registration_gate`、`registration_events` | 4 |
| **合计** | | **22** |

---

## 🔗 核心 ER 关系图

```mermaid
erDiagram
    users ||--o{ sessions : "id -> user_id (CASCADE)"
    users ||--o{ user_favorites : "internal_id -> user_id (CASCADE)"
    users ||--o{ user_colour_priorities : "internal_id -> user_id (CASCADE)"
    users ||--o{ user_map_routes : "internal_id -> user_id (CASCADE)"

    booths ||--o{ user_favorites : "id <-> booth_id (逻辑关联)"
    booths ||--o{ images_pixiv : "pixiv_id (逻辑关联)"
    booths ||--o{ images_twitter : "twitter_number_id (逻辑关联)"
    booths ||--o{ pixiv_twitter_absences : "pixiv_id (逻辑关联)"

    map_genres ||--o{ map_genre_regions : "(event_id, weekday, genre_key)"
    map_vacancies ||--o{ map_vacancy_regions : "(event_id, weekday, hall_group)"
```

> 💡 **外键设计说明**：
> - 所有“属于用户”的私密表（`sessions`、`user_favorites`、`user_colour_priorities`、`user_map_routes`）都建立了严格的数据库外键与 `ON DELETE CASCADE`，删除用户时个人数据自动级联清理。
> - `user_favorites.booth_id` 与 `booths.id` **刻意不设物理外键**，这样管理员执行“清空重采 `booths`”时，不会把用户的收藏记录连带删掉。

---

## 一、用户与会话（2 张）

### 1. `users` — 用户账号表

存储站点注册用户的基本信息与权限等级。同时维护 UUID（对外暴露、用于会话）和自增整数 `internal_id`（用于高频关联的个人子表，节省索引空间）。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `char(36)` | **PK** | UUID v4，对外标识用户（如 `X-Route-Owner`） |
| `internal_id` | `int` | **AUTO_INCREMENT, NOT NULL, UNIQUE** | 内部自增整数 ID，供收藏/颜色/路线表外键引用 |
| `username` | `varchar(32)` | **NOT NULL, UNIQUE** | 小写用户名（3–32 位字母数字下划线） |
| `password_hash` | `varchar(255)` | **NOT NULL** | `scrypt$<salt>$<key>` 密码哈希 |
| `permission_level` | `int` | **NOT NULL, DEFAULT 0** | 0 新用户；1 认证用户；2 管理员 |
| `created_at` | `datetime` | **NOT NULL** | 注册时间 |

**示例数据**：
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "internal_id": 7,
  "username": "alice",
  "password_hash": "scrypt$9f1a...c3b0$7e42...81ab",
  "permission_level": 1,
  "created_at": "2026-12-01 10:00:00"
}
```

---

### 2. `sessions` — 登录会话表

存储已签发的 Cookie 会话哈希与过期时间（默认 7 天）。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `token_hash` | `char(64)` | **PK** | Cookie 原始 Token 的 SHA-256 十六进制哈希 |
| `user_id` | `char(36)` | **NOT NULL, FK → `users.id` (CASCADE)** | 所属用户 UUID |
| `expires_at` | `datetime` | **NOT NULL** | 会话过期时间 |

- **索引**：`sessions_expiry_idx (expires_at)`（加速过期会话清理与检查）。

**示例数据**：
```json
{
  "token_hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "user_id": "550e8400-e29b-41d4-a716-446655440000",
  "expires_at": "2026-12-08 10:00:00"
}
```

---

## 二、个人收藏与路线（3 张）

### 3. `user_favorites` — 用户社团收藏表

记录每个用户收藏了哪些社团，以及对应的分组颜色与个人备注（Memo）。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `user_id` | `int` | **PK (联合), FK → `users.internal_id` (CASCADE)** | 用户内部 ID |
| `booth_id` | `varchar(32)` | **PK (联合)** | 社团 ID（对应 `booths.id`） |
| `colour` | `char(7)` | Nullable | 大写十六进制颜色码（如 `#FF3B30`）；`NULL` 表示未着色，可能仍保留 Memo，多数收藏功能仅认颜色非空的记录 |
| `memo` | `text` | **NOT NULL** | 个人备注（如必买清单、价格、摊位说明） |

**示例数据**：
```json
[
  { "user_id": 7, "booth_id": "90001", "colour": "#FF3B30", "memo": "新刊套组 2000円，先冲" },
  { "user_id": 7, "booth_id": "90004", "colour": "#007AFF", "memo": "下午顺路看看既刊" }
]
```

---

### 4. `user_colour_priorities` — 个人颜色优先级与路线系数表

保存每个用户自定义的收藏颜色排序权重，以及地图路线规划时的距离折算系数。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `user_id` | `int` | **PK (联合), FK → `users.internal_id` (CASCADE)** | 用户内部 ID |
| `colour` | `char(7)` | **PK (联合)** | 大写十六进制颜色码 |
| `priority` | `int` | **NOT NULL** | 列表按颜色排序时的先后顺序（数字越小越靠前） |
| `coefficient` | `double` | **NOT NULL, DEFAULT 1** | 路线规划权重系数（`0` 表示跳过，`0.01~1000` 越大越优先） |

**示例数据**：
```json
[
  { "user_id": 7, "colour": "#FF3B30", "priority": 0, "coefficient": 3.0 },
  { "user_id": 7, "colour": "#007AFF", "priority": 1, "coefficient": 1.0 }
]
```

---

### 5. `user_map_routes` — 个人巡摊路线表

按“用户 + 活动 + 曜日”持久化保存用户在地图规划器中生成或手动编辑的巡摊路线。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `user_id` | `int` | **PK (联合), FK → `users.internal_id` (CASCADE)** | 用户内部 ID |
| `event_id` | `varchar(32)` | **PK (联合)** | 活动 ID（如 `"108"`） |
| `weekday` | `char(1)` | **PK (联合)** | 曜日（`月火水木金土日`） |
| `route` | `json` | **NOT NULL** | `SavedRoute` JSON：包含起点方向 `side`（`東` / `西南`）与站点数组 `stops`（摊位站或自定义路标 `waypoint`） |

**示例数据**：
```json
{
  "user_id": 7,
  "event_id": "108",
  "weekday": "土",
  "route": {
    "side": "東",
    "stops": [
      { "hallGroup": "東1", "island": "A", "number": "01", "suffix": "a" },
      { "type": "waypoint", "id": "a1b2c3d4e5f60718293a4b5c6d7e8f90", "x": 15561200, "y": 4249800, "anchorX": 15561205, "anchorY": 4249802, "level": 1, "insideHall": false },
      { "hallGroup": "西1", "island": "あ", "number": "05", "suffix": "a" }
    ]
  }
}
```

---

## 三、社团目录与爬虫（3 张）

### 6. `booths` — 社团与摊位主表

全站核心基础数据表，记录从 Circle.ms 采集到的全部社团资料、摊位坐标键、社交账号与抓取时间戳。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `varchar(32)` | **PK** | Circle.ms 社团详情 ID（如 `"90001"`） |
| `event_id` | `varchar(32)` | **NOT NULL** | 所属活动 ID（如 `"108"`） |
| `comiket` | `int` | **NOT NULL** | Comiket 届数（如 `108`） |
| `circle_name` | `varchar(255)` | **NOT NULL** | 社团名称 |
| `circle_name_reading` | `varchar(1024)` | Nullable | `kuromoji` 生成的平假名/小写读音，用于五十音排序与搜索 |
| `author_name` | `varchar(255)` | Nullable | 作者 / 笔名 |
| `weekday` | `char(1)` | **NOT NULL** | 出展曜日（`月火水木金土日`） |
| `hall` | `varchar(16)` | **NOT NULL** | 场馆大方向（如 `東`、`西`、`南`） |
| `island_code` | `varchar(32)` | **NOT NULL** | 岛标（如 `A`、`あ`） |
| `booth_number` | `char(2)` | **NOT NULL** | 两位摊位编号（如 `01`、`05`） |
| `booth_suffix` | `varchar(2)` | Nullable | 摊位半格后缀：`a`、`b` 或 `ab`（整格） |
| `genre` | `varchar(255)` | Nullable | 题材名称（如 `ブルーアーカイブ`） |
| `genre_code` | `varchar(16)` | Nullable | 官方题材代码（如 `301`） |
| `circle_id` | `varchar(32)` | Nullable | Circle.ms 社团主页 ID |
| `pixiv_images_updated_at` | `datetime` | Nullable | Pixiv 作品图上次更新时间（Schema 顺序位于 `pixiv_id` 前，便于联动置空） |
| `pixiv_id` | `varchar(32)` | Nullable | 画师 Pixiv 数字 ID |
| `twitter_images_updated_at` | `datetime` | Nullable | Twitter 媒体图上次更新时间 |
| `twitter_number_id` | `varchar(32)` | Nullable | 解析出的 Twitter 不可变数字 ID |
| `twitter_id` | `varchar(64)` | Nullable | Twitter 用户名（不含 `@`） |
| `circle_appeal` | `longtext` | Nullable | 社团宣传文案（Circle Appeal） |
| `tags` | `longtext` | Nullable | 社团标签文本（逗号分隔） |
| `images` | `text` | **NOT NULL** | JSON 数组，记录已下载的社团宣传图文件名 |
| `source_url` | `text` | **NOT NULL** | Circle.ms 详情页原始 URL |
| `last_crawled_at` | `datetime` | **NOT NULL** | 最近一次解析 Circle.ms 社团详情的 UTC 时间，不是社团最后修改时间 |

- **索引**：
  - `booths_event_id_idx (event_id)`
  - `booths_location_idx (event_id, weekday, hall, island_code, booth_number, booth_suffix)`

**示例数据**：
```json
{
  "id": "90001",
  "event_id": "108",
  "comiket": 108,
  "circle_name": "青空工房",
  "circle_name_reading": "あおぞらこうぼう",
  "author_name": "蒼井",
  "weekday": "土",
  "hall": "東",
  "island_code": "A",
  "booth_number": "01",
  "booth_suffix": "a",
  "genre": "ブルーアーカイブ",
  "genre_code": "301",
  "circle_id": "500001",
  "pixiv_id": "11001",
  "twitter_number_id": "1450000000000000001",
  "twitter_id": "aozora_kobo",
  "tags": "新刊,イラスト集",
  "images": "[\"90001_1.jpg\"]",
  "source_url": "https://classic-webcatalog.circle.ms/Circle/90001",
  "last_crawled_at": "2026-12-01 08:30:00"
}
```

---

### 7. `crawl_jobs` — 爬虫任务进度表

持久化爬虫当前状态，用于页面轮询进度与服务重启后的断点续传。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `varchar(36)` | **PK** | 任务 UUID |
| `state` | `longtext` | **NOT NULL** | JSON 序列化后的 `CrawlJob`（含 `status`、`ids`、`completedIds`、`failures`、`sample` 等） |
| `updated_at` | `datetime` | **NOT NULL** | 最近写入时间 |

**示例数据**：
```json
{
  "id": "c1a2b3d4-0000-4000-8000-000000000001",
  "state": "{\"status\":\"details\",\"comiket\":108,\"ids\":[\"90001\",\"90002\",\"90003\",\"90004\"],\"completedIds\":[\"90001\",\"90002\"],\"failures\":{}}",
  "updated_at": "2026-12-01 08:31:00"
}
```

---

### 8. `circle_list_cache` — 社团列表缓存表

缓存从 Circle.ms 抓取到的全量社团 ID 列表，方便在“清空重采详情”或续传时跳过漫长的翻页列表阶段。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `varchar(32)` | **PK** | 缓存主键（固定标识或活动标识） |
| `state` | `longtext` | **NOT NULL** | JSON 序列化后的列表快照（含 `ids`、`eventId`、`completedAt`、`comiket`） |

**示例数据**：
```json
{
  "id": "syllabary",
  "state": "{\"comiket\":108,\"eventId\":\"108\",\"completedAt\":\"2026-12-01T08:20:00.000Z\",\"ids\":[\"90001\",\"90002\",\"90003\",\"90004\"]}"
}
```

---

## 四、社交媒图与品书（4 张）

### 9. `images_pixiv` — Pixiv 已缓存作品表

记录本地已缓存的 Pixiv 插画/漫画与画师的对应关系。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `image_id` | `varchar(32)` | **PK** | Pixiv 作品 ID |
| `pixiv_id` | `varchar(32)` | **NOT NULL** | 画师 Pixiv 数字 ID |

- **索引**：`images_pixiv_user_idx (pixiv_id)`

**示例数据**：
```json
{ "image_id": "123456789", "pixiv_id": "11001" }
```

---

### 10. `pixiv_twitter_absences` — Pixiv 未绑定 Twitter 缺席记录表

记录哪些 Pixiv 画师经确认“公开资料里没有填写 Twitter”，避免每次浏览反复请求 Pixiv 接口。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `pixiv_id` | `varchar(32)` | **PK** | 画师 Pixiv 数字 ID |
| `checked_at` | `datetime(3)` | **NOT NULL** | 毫秒精度检查时间 |
| `source` | `varchar(16)` | **NOT NULL, DEFAULT `'app'`** | 检查来源：`'web'` 或 `'app'`（**仅 `'web'` 会抑制补全重试**） |

**示例数据**：
```json
{ "pixiv_id": "11002", "checked_at": "2026-12-02 14:20:10.350", "source": "web" }
```

---

### 11. `social_image_lists` — 社交图片清单缓存表

按 `(provider, artist_id)` 缓存图片清单 JSON 与检查时间，供 Pixiv、Twitter 和品书使用。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `provider` | `varchar(16)` | **PK (联合)** | 来源/周期标识：`pixiv`、`twitter`、`shinagaki-new`、`shinagaki-v2` 或旧值 `shinagaki` |
| `artist_id` | `varchar(32)` | **PK (联合)** | 画师不可变数字 ID（品书为 `twitter_number_id`） |
| `checked_at` | `datetime(3)` | **NOT NULL** | 毫秒精度最近检查时间（用于判断缓存新鲜度） |
| `images` | `json` | **NOT NULL** | 图片条目数组（含 `id`、`tweetId`、`publishedAt` 等） |

**示例数据**：
```json
{
  "provider": "shinagaki-new",
  "artist_id": "1450000000000000001",
  "checked_at": "2026-12-04 19:00:00.120",
  "images": [
    { "id": "1980001", "url": "https://pbs.twimg.com/media/example?format=jpg&name=thumb", "tweetId": "1864000000000000001", "publishedAt": "2026-12-03T12:00:00.000Z", "mediaIndex": 0 }
  ]
}
```

---

### 12. `images_twitter` — Twitter 已缓存媒体图元数据表

记录已缓存的 Twitter 推文配图元数据及原推信息。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `image_id` | `varchar(32)` | **PK** | 本地归档图片 ID |
| `twitter_number_id` | `varchar(32)` | **NOT NULL** | Twitter 用户不可变数字 ID |
| `tweet_id` | `varchar(32)` | Nullable | 原推文 ID（用于拼接 `https://x.com/.../status/{tweet_id}`） |
| `tweet_created_at` | `datetime(3)` | Nullable | 推文发布时间（毫秒精度） |
| `media_index` | `int` | Nullable | 该图在多图推文中的序号 |

- **索引**：`images_twitter_user_idx (twitter_number_id)`

**示例数据**：
```json
{
  "image_id": "770001",
  "twitter_number_id": "1450000000000000001",
  "tweet_id": "1863000000000000001",
  "tweet_created_at": "2026-12-01 11:15:00.000",
  "media_index": 0
}
```

---

## 五、地图空位与分区（4 张）

这 4 张表由 `reconcileMapVacancies` 与 `organizeMapGenres` 根据 `booths` 和 `final.json` 自动生成，服务于地图页的高性能渲染。

### 13. `map_vacancies` — 地图空位半格明细表

记录“官方地图 `final.json` 中存在、但在该活动该曜日下 `booths` 表里没有社团占用”的每一个半格。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `event_id` | `varchar(32)` | **PK (联合)** | 活动 ID |
| `comiket` | `int` | **NOT NULL** | 届数 |
| `weekday` | `char(1)` | **PK (联合)** | 曜日 |
| `hall` | `varchar(16)` | **NOT NULL** | 大方向（如 `西`） |
| `hall_group` | `varchar(16)` | **PK (联合)** | 展厅名（如 `西1`） |
| `island_code` | `varchar(32)` | **PK (联合)** | 岛标（如 `あ`） |
| `booth_number` | `char(2)` | **PK (联合)** | 两位编号（如 `05`） |
| `booth_suffix` | `char(1)` | **PK (联合)** | 半格后缀（`a` 或 `b`） |
| `map_booth_id` | `varchar(128)` | **NOT NULL** | 对应 `final.json` 里的内部摊位标识 |
| `checked_at` | `datetime` | **NOT NULL** | 最近一次比对生成时间 |

- **索引**：`map_vacancies_event_idx (event_id)`

**示例数据**（迷你数据集中 `西1 あ05a` 被 `90004` 占用，`あ05b` 无人占用）：
```json
{
  "event_id": "108", "comiket": 108, "weekday": "土",
  "hall": "西", "hall_group": "西1", "island_code": "あ",
  "booth_number": "05", "booth_suffix": "b",
  "map_booth_id": "p001-b00001", "checked_at": "2026-12-01 09:00:00"
}
```

---

### 14. `map_vacancy_regions` — 合并后的地图空位矩形表

把 `map_vacancies` 按 `(event_id, weekday, hall_group)` 经扫描线算法合并后的矩形集合，直接交给前端 Canvas 批量绘制。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `event_id` | `varchar(32)` | **PK (联合)** | 活动 ID |
| `weekday` | `char(1)` | **PK (联合)** | 曜日 |
| `hall_group` | `varchar(16)` | **PK (联合)** | 展厅名（如 `西1`） |
| `rectangles` | `json` | **NOT NULL** | `MapRectangle[]` 数组：`[{ x, y, width, height }, ...]`（PDF 坐标系） |
| `checked_at` | `datetime` | **NOT NULL** | 生成时间 |

**示例数据**：
```json
{
  "event_id": "108", "weekday": "土", "hall_group": "西1",
  "rectangles": [{ "x": 320, "y": 410, "width": 10, "height": 20 }],
  "checked_at": "2026-12-01 09:00:00"
}
```

---

### 15. `map_genres` — 地图 Genre 分区元数据表

记录每个活动、每个曜日下出现的所有 Genre、自动分配的稳定区分色（黄金角 `137.5°` 色盘，重跑保留旧颜色）以及社团数。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `event_id` | `varchar(32)` | **PK (联合)** | 活动 ID |
| `weekday` | `char(1)` | **PK (联合)** | 曜日 |
| `genre_key` | `varchar(300)` | **PK (联合)** | 唯一编码键，格式 `<code长>:<code>:<genre长>:<genre>` |
| `genre` | `varchar(255)` | Nullable | 题材原名 |
| `genre_code` | `varchar(16)` | Nullable | 题材代码 |
| `color` | `char(7)` | **NOT NULL** | 地图分区渲染色（如 `#5c87c4`） |
| `circle_count` | `int` | **NOT NULL** | 该日该题材的社团数 |
| `checked_at` | `datetime` | **NOT NULL** | 生成时间 |

**示例数据**：
```json
{
  "event_id": "108", "weekday": "土",
  "genre_key": "3:301:8:ブルーアーカイブ",
  "genre": "ブルーアーカイブ", "genre_code": "301",
  "color": "#5c87c4", "circle_count": 2,
  "checked_at": "2026-12-01 09:05:00"
}
```

---

### 16. `map_genre_regions` — 合并后的地图 Genre 色块矩形表

记录每个 Genre 在每个展厅中经扫描线合并后的 PDF 坐标矩形块，供地图 Genre 图层直接渲染。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `event_id` | `varchar(32)` | **PK (联合)** | 活动 ID |
| `weekday` | `char(1)` | **PK (联合)** | 曜日 |
| `hall_group` | `varchar(16)` | **PK (联合)** | 展厅名 |
| `genre_key` | `varchar(300)` | **PK (联合)** | 对应 `map_genres.genre_key` |
| `rectangles` | `json` | **NOT NULL** | `MapRectangle[]` 数组：`[{ x, y, width, height }, ...]` |

**示例数据**：
```json
{
  "event_id": "108", "weekday": "土", "hall_group": "東1",
  "genre_key": "3:301:8:ブルーアーカイブ",
  "rectangles": [{ "x": 100, "y": 200, "width": 20, "height": 20 }]
}
```

---

## 六、AI 翻译缓存（2 张）

### 17. `genre_translations` — Genre 类别译名表

全站共享的题材名称翻译缓存（通过原文 SHA-256 去重，避免大小写/排序规则碰撞）。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `name_hash` | `char(64)` | **PK (联合)** | `SHA-256(source)` |
| `language` | `char(2)` | **PK (联合)** | 目标语言码（`zh` / `en`） |
| `source` | `varchar(255)` | **NOT NULL** | 日文原文 |
| `translation` | `varchar(255)` | **NOT NULL** | DeepSeek 译文 |

**示例数据**：
```json
{
  "name_hash": "7c9e6679742540de944be07fc1f90ae77c9e6679742540de944be07fc1f90ae7",
  "language": "zh",
  "source": "ブルーアーカイブ",
  "translation": "碧蓝档案"
}
```

---

### 18. `booth_text_translations` — 社团文本按需翻译缓存表

缓存单个 Tag 或整段 Circle Appeal 的译文。因为以内容哈希为主键，多个社团共用同一个 Tag（如 `新刊`）时只需翻译存储一次。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `source_hash` | `char(64)` | **PK (联合)** | `SHA-256(待翻译文本)` |
| `field` | `varchar(16)` | **PK (联合)** | 字段类型：`tags` 或 `circle_appeal` |
| `language` | `char(2)` | **PK (联合)** | 目标语言码（`zh` / `en`） |
| `translation` | `longtext` | **NOT NULL** | DeepSeek 译文 |

**示例数据**：
```json
[
  { "source_hash": "a94a8fe5...19d", "field": "tags", "language": "zh", "translation": "新刊" },
  { "source_hash": "b73c11d2...48e", "field": "circle_appeal", "language": "zh", "translation": "本次带来碧蓝档案全彩插画集，欢迎来摊位试阅！" }
]
```

---

## 七、访问与注册限制（4 张）

### 19. `twitter_accounts` — Twitter 账户池

固定使用 ID 1～3。API Key 在写入前以 AES-256-GCM 加密，不能通过管理接口读回。

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `int` | **PK** | 账户槽位编号 |
| `api_key` | `text` | Nullable | 密文；`NULL` 表示未配置 |
| `enabled` | `boolean` | **NOT NULL, DEFAULT true** | 是否启用 |
| `usage_count` | `int` | **NOT NULL, DEFAULT 0** | 上次更新时的近期调用次数 |
| `locked` | `boolean` | **NOT NULL, DEFAULT false** | 是否进入冷却 |
| `refill_at` | `datetime(3)` | **NOT NULL** | 已计算恢复次数的时间基准，UTC |
| `admin_warning_at` | `datetime(3)` | Nullable | 管理员触发上游 429 的时间，UTC |
| `admin_warning_user_id` | `char(36)` | Nullable | 触发警告的管理员 ID，不设外键 |

例如：`{ "id": 1, "api_key": "<密文>", "enabled": true, "usage_count": 30, "locked": true, "refill_at": "2026-12-01 10:00:00.000" }`。运行时会按经过的时间计算剩余次数，并不每秒改写数据库。

### 20. `twitter_user_usage` — 近期用户调用次数

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `identity` | `char(64)` | **PK** | 用户 ID 或访客 IP 经 HMAC-SHA-256 计算的标识 |
| `usage_count` | `int` | **NOT NULL, DEFAULT 0** | 上次更新时的近期上游 API 调用数 |
| `refill_at` | `datetime(3)` | **NOT NULL** | 已计算恢复次数的时间基准，UTC |

例如 `{ "identity": "<64位标识>", "usage_count": 4, "refill_at": "2026-12-01 10:00:00.000" }`。管理员不占用用户额度；各用户和访客的恢复间隔见 [账号与限流说明](./01-architecture-and-auth.md)。

### 21. `registration_gate` — 注册并发锁

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `int` | **PK** | 固定为 `1` 的单行锁 |

例如 `{ "id": 1 }`。多个注册事务先锁定此行，再检查和写入注册记录，避免并发突破上限。

### 22. `registration_events` — 近期成功注册记录

| 字段名 | 类型 | 约束 / 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `id` | `int` | **PK, AUTO_INCREMENT** | 记录编号 |
| `ip_hash` | `char(64)` | **NOT NULL** | 注册 IP 经 HMAC-SHA-256 计算的标识 |
| `created_at` | `datetime(3)` | **NOT NULL** | 成功注册时间，UTC |

索引：`registration_events_created_idx (created_at)`、`registration_events_ip_idx (ip_hash, created_at)`。例如 `{ "id": 1, "ip_hash": "<64位标识>", "created_at": "2026-12-01 10:00:00.000" }`。超过 24 小时的记录在后续注册时清理；表不保存原始 IP。
