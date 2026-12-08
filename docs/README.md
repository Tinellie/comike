# Comike 项目文档中心

> 📌 **一句话定位**：Comike 是一套面向 Comic Market（Comiket）参展规划的全栈 Web 系统——把官方 PDF 场馆图、Circle.ms 社团目录、个人收藏清单、Pixiv/Twitter 作品与品书（お品書き）、AI 翻译和会场步行路线规划整合在一个界面里。

---

## 🧭 文档目录

| 序号 | 文档 | 核心内容 | 适合读者 |
| :---: | :--- | :--- | :--- |
| 00 | **当前页**：[README.md](./README.md) | 项目全貌、角色权限矩阵、目录结构、全套文档共用的迷你示例数据集 | 所有人 |
| 01 | [系统架构、账号权限与安全机制](./01-architecture-and-auth.md) | 前后端分层、静态资源布局、登录态（Cookie + `scrypt`）、同源校验与接口鉴权 | 开发者 / 运维 |
| 02 | [社团浏览、个人收藏、导入与翻译](./02-booths-favorites-and-import.md) | 首页筛选排序、社团详情、颜色优先级、Circle.ms/Twitter 收藏导入、DeepSeek 翻译、Genre 头图 | 用户 / 开发者 |
| 03 | [社交媒图、Twitter 补全与品书采集](./03-social-media-and-shinagaki.md) | Pixiv/Twitter 缓存与实时预览、Pixiv 反查 Twitter 补全、品书（お品書き）双周期采集 | 用户 / 开发者 |
| 04 | [交互式会场地图与路线规划器](./04-map-and-route-planner.md) | 多图层 Canvas 地图、坐标变换、OSM+馆内路网、加权最短路规划算法、空位/Genre 矩形合并 | 用户 / 开发者 |
| 05 | [后台采集、PDF 地图识别与部署](./05-crawler-and-map-recognition.md) | Circle.ms 远程登录爬虫、6 步 Python OCR 识别流水线、Preview 校验台、Docker 部署与备份 | 管理员 / 开发者 |
| 06 | [全量数据表结构说明（18 张表）](./06-database-schema.md) | 全部 18 张 MySQL 表的 ER 关系、逐字段定义、主键/索引与示例数据 | 开发者 / 运维 |
| 07 | [地图数据文件与格式](./07-map-data-formats.md) | 地图 JSON、OSM、配准参数、坐标与文件之间的关系 | 开发者 / 管理员 |
| 08 | [静态资源、保存格式与用途](./08-static-assets.md) | 参考文件、地图产物、社团与社交图片的目录、命名及备份 | 开发者 / 运维 |
| 09 | [社交媒体接口与功能流程](./09-social-media-api-workflows.md) | Pixiv 和 Twitter 上游接口、站内接口、每项功能的处理步骤 | 用户 / 开发者 |

---

## 🏗️ 系统全景图

```mermaid
flowchart LR
    subgraph Client["前端 React 19 + MUI 9 + Vite 8"]
        Home["🏠 Home 社团列表/详情"]
        Map["🗺️ Map 地图/路线规划"]
        Import["📥 Import 收藏导入"]
        Preview["🔍 Preview OCR 预览"]
        CrawlerUI["🤖 Crawler 采集控制台"]
    end

    subgraph Server["后端 Express 5 + Drizzle ORM + Node.js"]
        API["REST API (/api/*)"]
        Auth["账号与 Session"]
        Social["Pixiv / Twitter / 品书"]
        Trans["DeepSeek 翻译与读音"]
        CrawlSvc["Playwright + Crawlee 爬虫"]
        Reconcile["空位 / Genre 区域整理"]
    end

    subgraph Data["数据与资产层"]
        MySQL[("MySQL 8.4\n18 张业务表")]
        Storage["storage/\n社团图 / 社交图 / 品书 / Genre头图"]
        MapAssets["tools/booth-recognition/output/\nfinal.json + result.json + PDF预览"]
        Ref["ref/\nosm-map.osm + hall-transforms.json"]
    end

    subgraph Offline["离线 / OCR 镜像工具"]
        OCR["Python OCR 6步流水线\nPaddleOCR + OpenCV + OR-Tools"]
    end

    Client <--> API
    API --> Auth & Social & Trans & CrawlSvc & Reconcile
    Server <--> MySQL
    Server <--> Storage
    Server --> MapAssets & Ref
    OCR --> MapAssets
```

---

## 👥 按角色划分的功能矩阵

不同身份登录后，顶部导航栏与可用能力不同：

| 功能模块 | 🚶 游客（未登录） | 👤 登录用户（等级 0 / 1） | 👑 管理员（等级 2） |
| :--- | :---: | :---: | :---: |
| 首页社团列表浏览、筛选、搜索、排序 | ✅ | ✅ | ✅ |
| 查看社团详情、已缓存的 Pixiv / Twitter 作品图 | ✅ | ✅ | ✅ |
| 切换 Genre 显示语言（日 / 中 / 英） | ✅ | ✅ | ✅ |
| 查看会场地图、OSM/卫星/PDF 图层、Genre 分区、空位 | ✅ | ✅ | ✅ |
| 编辑个人收藏颜色与 Memo、调整颜色优先级与权重系数 | 🔒 需登录 | ✅ | ✅ |
| 在地图上高亮个人收藏、规划/保存/统计巡摊路线 | 🔒 需登录 | ✅ | ✅ |
| 从 Circle.ms 或 Twitter 关注列表导入个人收藏 | 🔒 需登录 | ✅ | ✅ |
| Twitter 实时画廊 | ✅（按 IP 限流） | ✅（按等级限流） | ✅ |
| Pixiv 实时预览、Pixiv/Twitter 批量抓图、Twitter 账号补全 | 🔒 需登录 | ✅ | ✅ |
| 采集并查看已收藏社团的品书（お品書き） | 🔒 需登录 | ✅ | ✅ |
| 按需翻译社团 Tags 与 Circle Appeal（DeepSeek） | 🔒 需登录 | ✅ | ✅ |
| 编辑社团 Links ID（Circle.ms / Pixiv / Twitter） | 🔒 需管理员 | 🔒 需管理员 | ✅ |
| 手动指定某个 Genre 的代表头图 | 🔒 需管理员 | 🔒 需管理员 | ✅ |
| 地图上校准展厅变换参数并保存 `hall-transforms.json` | 🔒 需管理员 | 🔒 需管理员 | ✅ |
| 访问 `/preview` 查看 OCR 识别图层并触发重新生成 | 🔒 需管理员 | 🔒 需管理员 | ✅ |
| 访问 `/crawler` 远程登录采集、初始化数据库、清空重采、地图整理 | 🔒 需管理员 | 🔒 需管理员 | ✅ |
| 访问 `/dashboard` 管理 Twitter 账户、用户权限与查看日志 | 🔒 需管理员 | 🔒 需管理员 | ✅ |

---

## 📁 仓库核心目录速览

```text
comike/
├── client/                  # 前端 SPA（React 19 + TypeScript + MUI 9 + Vite 8）
│   └── src/
│       ├── auth/            # 登录上下文与管理员路由守卫
│       ├── booths/          # 社团列表、详情、编辑、颜色偏好、翻译、Twitter补全
│       ├── genres/          # Genre 译名语言切换与头图加载
│       ├── locations/       # 摊位位置文本格式化与假名注音（wanakana）
│       ├── map/             # Canvas 会场地图（底图、展厅、摊位、设置、路线规划）
│       ├── pages/           # 6 个页面入口：Home / Map / Import / Preview / Crawler / Login
│       ├── preview/         # OCR 识别结果 13 图层预览渲染器
│       └── social/          # Pixiv / Twitter / 品书画廊组件
├── server/                  # 后端服务（Express 5 + Drizzle ORM + MySQL2）
│   ├── drizzle/             # Drizzle 自动生成的 SQL 迁移脚本
│   └── src/
│       ├── auth/            # 注册/登录/Session/管理员 CLI
│       ├── booths/          # 社团查询、编辑、读音生成、空位与 Genre 区域整理
│       ├── boothTranslations/ # Tags & Circle Appeal 按需翻译
│       ├── colours/         # 个人颜色优先级与路线权重系数
│       ├── crawler/         # Circle.ms 远程登录、列表/详情爬虫、图片下载
│       ├── db/              # 连接池、22 张表 Schema、初始化建库迁移
│       ├── favorites/       # Circle.ms 收藏导入 & Twitter 关注导入
│       ├── genreIcons/      # Genre 代表头图自动选择与手动覆盖
│       ├── genres/          # Genre 类别 DeepSeek 翻译服务
│       ├── mapRoutes/       # 个人保存的巡摊路线读写
│       └── social/          # Pixiv（App + Web）、Twitter（rettiwt-api）、品书服务
├── tools/booth-recognition/ # Python PDF 官方地图识别流水线（PaddleOCR + OR-Tools）
├── ref/                     # 参考底图数据（osm-map.osm、hall-transforms.json、official-map.pdf）
├── storage/                 # 运行期本地媒体目录（booths/ pixiv/ twitter/ shinagaki/ genre-icons/）
├── deploy/                  # Docker 入口脚本、本地导出、备份与恢复脚本
└── docs/                    # 本套文档
```

---

## 🧪 全套文档共用的“迷你示例数据集”

为了让文档的机理说明直观好算，下面使用一组**虚构且缩小数量级的示例数据**；活动 ID、展厅、社团与颜色不代表当前数据库中的真实记录：

- **活动**：`event_id = "108"`，`comiket = 108`（C108），共 2 天：`土`（1日目）、`日`（2日目）
- **展厅**：`東1`（岛标 `A`、`B`）、`西1`（岛标 `あ`）
- **4 个示例社团**（均在 1日目 `土`）：

| `booths.id` | 社团名 | 位置 (`hall` / `island` / `num` / `suffix`) | Genre | Pixiv ID | Twitter ID |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `90001` | `青空工房` | `東` / `A` / `01` / `a` | `ブルーアーカイブ` (`301`) | `11001` | `aozora_kobo` |
| `90002` | `星屑茶房` | `東` / `A` / `01` / `b` | `ブルーアーカイブ` (`301`) | `11002` | *(空，待补全)* |
| `90003` | `夜風堂` | `東` / `A` / `02` / `ab` | `オリジナル` (`100`) | *(无)* | `yokazedo` |
| `90004` | `白猫亭` | `西` / `あ` / `05` / `a` | `艦これ` (`210`) | `11004` | `shironeko_tei` |

- **1 位示例用户**：`username = "alice"`，`internal_id = 7`，收藏了 `90001`（红色 `#FF3B30`，系数 `3.0`，必买）和 `90004`（蓝色 `#007AFF`，系数 `1.0`，顺路看）。

> 💡 后续各篇文档在讲解筛选、翻译、补全、空位合并、加权寻路和数据库记录时，都会直接引用这 4 个社团和用户 `alice`。
