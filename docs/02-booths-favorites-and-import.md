# 02. 社团浏览、个人收藏、导入与翻译

> 📌 本篇说明：用户日常最常使用的“查社团、做标记、导收藏、看译文”整套功能，以及背后的数据查询、曜日推算、假名读音、DeepSeek 翻译缓存和 Genre 头图选择机制。

---

## 1. 首页社团列表与详情（`/`）

### 1.1 用户角度能做什么

- **多维度筛选**：
  - **活动 / 日目**：自动选中最新活动，可多选 `1日目`、`2日目` 等。
  - **展厅群（Hall Group）**：按场馆区域筛选（如 `東1`、`東2`、`西1`、`南1`）。
  - **Genre（题材类别）**：支持多选类别，每个类别旁可显示自动/手动挑选的代表头图。
  - **收藏颜色 & 仅看收藏**：登录后可勾选“仅显示已收藏”，并按自己标记的颜色筛选。
- **关键词搜索**：输入社团名、假名读音、作者名、摊位号、标签或简介片段实时过滤。
- **四种排序方式**（均支持升序/降序）：
  - `location`：按展厅与摊位号顺序排列（默认）
  - `name`：按社团名日文读音（五十音顺序）排列
  - `genre`：按 Genre 分组排列
  - `colour`：按**个人颜色优先级**排列（未收藏或未设色排在后面）
- **社团详情面板**：
  - 展示社团位置（带片假名/平假名注音开关）、Genre、Tags、Circle Appeal、社团宣传图（Cut / 摊位图）。
  - 展示外部链接（Circle.ms、Pixiv、Twitter），**管理员**可直接在线修改或清空账号 ID。
  - 登录后可直接修改该社团的**收藏颜色**与**个人 Memo**（最多 65,535 字节 UTF-8 文本）。
  - 嵌入 **Pixiv / Twitter / 品书** 图片画廊（详见 [03-social-media-and-shinagaki.md](./03-social-media-and-shinagaki.md)）。
  - **颜色优先级配置**：拖拽调整收藏颜色的先后顺序，并可为每种颜色设置地图路线规划用的权重系数（`0` 或 `0.01 ~ 1000`）。

### 1.2 背后运作机理

#### ① 怎么仅凭“曜日”自动推算“1日目 / 2日目”？（`server/src/booths/catalog.ts`）

Circle.ms 详情页里记录的是星期几（`月火水木金土日`），而不是“第几天”。系统用 `eventDays()` 自动还原顺序：

- **规则**：把该活动出现过的所有曜日映射到 `0..6`（周一到周日），计算相邻两个曜日在 7 天环上的间隔，**最大间隔的后一天就是 1日目**。
- **举例**：
  - 数据库里出现 `["日", "土"]` → 索引 `[5, 6]` → 环上间隔分别为 `6 - 5 = 1`（土→日）和 `(5 + 7) - 6 = 6`（日→土）。
  - 最大间隔是 `6`（出现在 `日` 之后），所以 `土` 排第一（`1日目`），`日` 排第二（`2日目`）。
  - 如果出现 `["月", "水", "金"]` 这种间隔相等、无法唯一判断起点的情况，则退回按周一至周日排列，并在返回里附带 `warning` 提示。

#### ② 社团名怎么按日文五十音排序？（`server/src/booths/reading.ts`）

数据库 `booths` 表存有一个专门的衍生字段 `circle_name_reading`：

1. 采集社团入库时（或通过 `npm run db:readings -w server` 回填），服务端调用 **kuromoji** 日文分词器对 `circle_name` 做 NFKC 规范化并分词。
2. 提取每个词元的读音（片假名），统一转成**平假名 + 小写字母**存入 `circle_name_reading`。
3. **举例**：
   - `青空工房` → 分词为 `青空 (アオゾラ)` + `工房 (コウボウ)` → 存入 `あおぞらこうぼう`。
   - `星屑茶房` → 存入 `ほしくずさぼう`。
   - 排序时直接按 `circle_name_reading` 排序，`あ` 开头的 `青空工房` 自然排在 `ほ` 开头的 `星屑茶房` 前面，不会因为汉字 Unicode 编码乱序。

#### ③ 展厅群（Hall Group）是怎么匹配出来的？

数据库里 `booths.hall` 只存大方向（如 `東`、`西`、`南`），并不直接存“東1”还是“東2”。
服务端启动时会读取地图识别产物 `final.json`（由 `createHallGroupsLoader` 按文件 `mtime` 缓存），里面记录了每个展厅包含哪些岛标：

```json
// 缩小示例：final.json 里的展厅与岛标映射
[
  { "name": "東1", "direction": "東", "islands": ["A", "B"] },
  { "name": "西1", "direction": "西", "islands": ["あ"] }
]
```

于是社团 `90001`（`hall = "東"`, `island_code = "A"`）会自动被归入 `東1`；如果某个岛标未出现在地图中，则会标记为 `東（未匹配）`。

---

## 2. 个人收藏导入（`/import`）

用户无需手动一个个点收藏，支持两种导入方式：Circle.ms 导入以其收藏列表**替换**当前站点用户的收藏；Twitter 关注导入则为匹配的未着色社团添加灰色收藏。

### 2.1 方式一：Circle.ms 收藏导入

**用户操作流程**：
1. 在 `/import` 页面点击“开始导入”。
2. 页面弹出**远程浏览器窗口**（`RemoteLoginWindow`），显示服务端无头 Chromium 里的 Circle.ms 登录页，用户通过点击与键盘输入登录自己的 Circle.ms 账号。
3. 登录确认后，后端自动翻页读取 `table.t-user-favorites`，读完后自动退出 Circle.ms 会话并写入数据库。

**背后机理**：
- 状态机严格按阶段流转：`idle → waiting_login → crawling → logging_out → saving → succeeded`（失败则 `failed`，中途停止则 `cancelled`）。
- 每个用户的导入会话独立创建临时 `RemoteLogin` 实例，**不落盘保存用户的 Circle.ms 登录态**，抓取完毕立即执行登出流程，确保隐私安全。
- 完整读取并成功退出 Circle.ms 后，导入结果替换当前用户在本项目的 `user_favorites`：颜色和 Memo 以 **Circle.ms 导入内容**为准，不会合并保留站内原值；失败或取消时原有收藏保持不变。

### 2.2 方式二：Twitter 关注列表导入

**用户操作流程**：
1. 在 `/import` 页面输入自己的 Twitter 用户名（如 `@alice_jp` 或 `alice_jp`，1–15 位字母数字下划线）。
2. 点击开始后，后台自动分页拉取该账号关注的 Twitter 用户，与本地 `booths.twitter_id` 用户名做比对。
3. 匹配成功的社团自动加入该用户的收藏，并在页面汇报 `新增 N 个 booth 收藏`。

**背后机理（`server/src/favorites/twitter.ts`）**：
- 通过 `RettiwtSource.following()` 分页抓取关注列表，带 **15 分钟超时保护**；同一时间全站只允许运行一个 Twitter 关注导入任务（冲突返回 `409`），避免触发上游接口风控。
- **举例**：
  - 用户 `alice` 关注了 3 个账号：`aozora_kobo`、`yokazedo`、`random_news`。
  - 系统对比 4 个示例社团：
    - `aozora_kobo` → 命中 `90001`（`alice` 已收藏，跳过不覆盖原颜色/Memo）
    - `yokazedo` → 命中 `90003`（`alice` 未收藏，新增一条灰色 `#808080` 的 `user_favorites` 记录）
    - `random_news` → 不在 `booths` 表中，忽略
  - 最终返回：`following: 3, added: 1`。

---

## 3. AI 翻译与假名注音

系统集成了 **DeepSeek API**（配置环境变量 `DEEPSEEK_API_KEY`）实现两类翻译，并全部做**内容哈希去重缓存**，保证相同原文全站只翻译一次。

### 3.1 Genre 类别译名（`server/src/genres/service.ts`）

- **用户角度**：点击右上角语言菜单（`GenreMenu`），可在日文原名、中文译名、英文译名之间一键切换；所有页面（首页列表、地图 Genre 面板、路线统计）同步生效。
- **背后机理**：
  1. 扫描 `booths` 表中所有去重后的 `genre` 字符串，计算 `SHA-256(source)` 作为 `name_hash`。
  2. 找出 `genre_translations` 表里缺少 `zh` 或 `en` 译文的条目。
  3. 用 MySQL 分布式锁 `GET_LOCK('comike_genre_translations', 180)` 防止多请求并发重复翻译。
  4. 按每批 **10 个**提交 DeepSeek 翻译，结果用 `INSERT IGNORE` 落库。
  5. 失败后自动进入 **60 秒冷却期**（期间重复触发返回 `HTTP 429`）。

**数据示例**：
| `source` | `language` | `translation` |
| :--- | :---: | :--- |
| `ブルーアーカイブ` | `zh` | `碧蓝档案` |
| `ブルーアーカイブ` | `en` | `Blue Archive` |

### 3.2 社团 Tags 与 Circle Appeal 按需翻译（`server/src/boothTranslations/service.ts`）

- **用户角度**：登录用户在社团详情页可查看 `tags` 和 `circle_appeal` 的译文，无需等待全量预翻译，点开即按需翻译并缓存。
- **背后机理**：
  - `tags` 字段会先按中英文逗号 `[,，]` 拆分成独立标签逐个查缓存、逐个翻译，再按原分隔符拼回——这样 100 个社团都写了 `新刊` 这个标签时，只会调用 1 次翻译！
  - `circle_appeal` 作为整段文本处理，单次文本上限 **24,000 UTF-8 字节**。
  - 服务端维护一个最大长度 **200**、最大并发 **2** 的翻译队列，并用数据库锁保证同一条 `(source_hash, field, language)` 不会被重复请求。
  - 缓存键为 `(source_hash, field, language)`，存入 `booth_text_translations` 表。

### 3.3 摊位假名注音（`client/src/locations/`）

- 岛标中大量使用平假名、片假名（如 `西1 あ05a`）。前端引入 `wanakana`，开启注音开关后会自动在假名岛标旁标注罗马音，方便不熟悉假名的用户快速认路和搜索。

---

## 4. Genre 代表头图机制（`server/src/genreIcons/service.ts`）

为了让地图和筛选菜单里的每个 Genre 更直观，系统会为每个 Genre 挑选一张社团缩略图作为“代表头图”：

- **索引文件位置**：`storage/genre-icons/index.json`（原子写入：先写 `.tmp` 再 `rename`，避免读到半截 JSON）。
- **自动选择逻辑**：
  1. 针对每个 `genre_key`，从最新活动的候选社团中按规则选出第一个在本地 `storage/booths/c{comiket}/` 存在有效图片文件的社团第一张图。
  2. 记录 `boothId`、`image` 文件名与文件修改时间 `mtime`。
- **管理员手动指定**：
  - 管理员可以在社团详情或地图右键菜单里点击“设为该 Genre 头图”（可指定第 1 张或第 2 张社团图），调用 `PUT /api/genre-icons/:boothId`。
  - 对应条目会被标记 `manual: true`，后续自动刷新时会优先保留管理员选定的图片（除非源图片文件被删除，才会自动回退）。
