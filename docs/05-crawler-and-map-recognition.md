# 05. 后台采集、PDF 地图识别与部署运维

> 📌 本篇说明：面向管理员和开发者的核心底层流水线——如何把 Circle.ms 社团数据采进库、如何把官方 PDF 场馆图转成可交互坐标数据，以及 Docker 双镜像部署与备份恢复方案。

---

## 1. Circle.ms 后台数据采集（`/crawler`）

### 1.1 管理员角度能做什么

- **初始化数据库**：一键执行建库与 Drizzle 迁移（`POST /api/crawler/initialize`）。
- **远程浏览器登录**：点击打开登录窗口，直接在网页里操作服务端无头 Chromium 完成 Circle.ms 登录（含验证码/二步验证），登录态持久化在 `.local/crawler/auth.json`。
- **采集控制**：
  - **开始采集 / 继续采集（`resume`）**：支持断点续传；可勾选 `refreshList` 强制重新抓取社团列表，否则复用 `circle_list_cache` 直接补抓详情。
  - **停止采集**：安全中止正在运行的任务并保存进度。
  - **清空重采**：二次输入 `清空` 确认后，删除当前 `booths` 记录、任务进度与本地社团图片文件（**保留列表缓存与登录会话**，方便快速重抓详情）。
- **地图整理面板**：查看当前最新活动的空位（`vacancies`）与 Genre 区域整理状态，并可手动一键重跑 `vacancies` 或 `genres` 整理。

### 1.2 背后运作机理（`server/src/crawler/`）

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> waiting_login: 未登录时启动
    waiting_login --> listing: 登录确认成功
    idle --> listing: 已有有效 auth.json
    listing --> details: 列表收集完成 (存入 circle_list_cache)
    details --> reconciling: 详情与图片全部完成
    reconciling --> completed: 自动执行空位 & Genre 整理
    listing --> interrupted: 服务重启
    details --> interrupted: 服务重启
    interrupted --> details: 点击继续 (resume=true)
```

1. **远程登录透传（`RemoteLogin` + `remoteLoginRoutes.ts`）**：
   - 后端启动 Playwright Chromium，以固定视口截图给前端轮询显示；前端捕获鼠标点击、滚轮和键盘事件，通过 API 转发给服务端浏览器执行。
2. **两阶段采集 + 断点续传**：
   - **列表阶段（`list.ts`）**：按五十音/页码抓取活动下全部社团 ID，写入 `circle_list_cache`。
   - **详情阶段（`details.ts`）**：使用 Crawlee 并发抓取每个社团详情页（`parser.ts` 用 Cheerio 解析社团名、位置、Genre、Pixiv/Twitter 链接、Tags、Appeal），调用 `kuromoji` 生成 `circle_name_reading`，下载社团宣传图到 `storage/booths/c{comiket}/{boothId}_{index}.jpg`。
   - **进度节流落库**：每隔 ≥1 秒将当前任务快照写入 `crawl_jobs`；如果服务异常重启，`CrawlerService.restore()` 会自动将未完成任务置为 `interrupted`，管理员点“继续”即可跳过 `completedIds`。
3. **采集后自动联动**：
   - 详情采集结束后，自动执行 `reconcileMapVacancies(final.json, eventId)` 与 `organizeMapGenres(final.json, eventId)`，把最新社团数据与官方地图半格对齐。

---

## 2. 官方 PDF 地图识别流水线（`tools/booth-recognition/`）

Comiket 官方只发布 PDF 格式的场馆配置图（`ref/official-map.pdf`），没有现成的半格坐标 JSON。项目内置了一套基于 **Python + PaddleOCR + OpenCV + Google OR-Tools** 的 6 步识别流水线（入口：`map_recognition/pipeline.py`）。

### 2.1 6 步识别流水线详解

```mermaid
flowchart TB
    PDF["ref/official-map.pdf"] --> S1
    S1["Step 1: 摊位框与编号 OCR\nBoothRecognizer (OpenCV + PaddleOCR)"] --> S2
    S2["Step 2: 像素邻接聚类为 Block\nBoothBlockGrouper"] --> S3
    S3["Step 3: 岛标识别与序列纠错\nIslandRecognizer + IslandContextRefiner"] --> S4
    S4["Step 4: 约束优化分配 Block → Island\nBoothIslandAssigner (OR-Tools CP-SAT)"] --> S5
    S5["Step 5: 岛标中心对齐\nIslandMarkerAligner"] --> S6
    S6["Step 6: 半格 a/b 切分 + 后处理\nHalfBoothSplitter + HallOutline + HallLabels + PathGraph"] --> OUT
    OUT["输出到 output/official-map/\nresult.json + final.json + page-XXX-pdf.png + page-XXX-paths.json"]
```

用缩小版的“東1 展厅（含 A 岛 01~02）”举例说明每一步做了什么：

1. **Step 1（摊位框与编号识别）**：从 PDF 渲染高分辨率图像，检出每个摊位矩形框并 OCR 读出编号 `01`、`02`。
2. **Step 2（Block 分组）**：把像素直接相邻的摊位框聚成连续的矩形排（`Block`），例如 `01` 和 `02` 挨在一起构成 `Block #1`。
3. **Step 3（岛标识别 + 上下文纠错）**：识别过道里的字母/假名岛标（如 `A`、`B`）；`IslandContextRefiner` 根据整页标签类型（拉丁字母页还是假名页）和相邻序列规律纠正 OCR 误识（例如把 `A` 旁边的误识 `8` 纠正回 `B`）。
4. **Step 4（OR-Tools 约束分配）**：用组合优化求解器（时间上限 30 秒），在满足“同岛编号递增/连续、距离最近、不交叉”等约束下，把每个 `Block` 归属到对应岛标（如 `Block #1 → 岛 A`）。
5. **Step 5（岛标中心对齐）**：统一校准每个岛标的布局方向（横排/竖排）和中心锚点。
6. **Step 6（半格切分与辅助图层）**：
   - 把每个完整摊位框（如 `A01`）按方向一分为二，切出精确的 `A01a` 和 `A01b` 两个半格坐标。
   - 同时提取展厅外轮廓（`hall_outline.py`）、展厅文字标签（`hall_labels.py`）、展厅内部可通行过道图（`path_graph.py`），并导出干净的 PDF 预览底图 `page-001-pdf.png`。

### 2.2 管理员校验台（`/preview`）

管理员打开 `/preview` 可以逐页核对识别精度，自由勾选/关闭 **13 个调试图层**：
`background`（底图）、`preprocessPdf`（PDF 预处理图）、`boxes`（摊位框）、`blockFrames`（Block 外框）、`numbers`（编号）、`islands`（岛标）、`groups`（分组连线）、`gaps`（编号缺口）、`halfBooths`（a/b 半格）、`hallOutline`（展厅轮廓）、`hallLabels`（展厅标签）、`pathGraph`（过道图）、`boothFacing`（摊位朝向箭头）。

> 💡 如果服务器运行的是**完整 OCR 镜像**（`OCR_ENABLED=true`），管理员可以直接在 `/preview` 点击“重新生成”触发后台 Python 流水线；如果是轻量生产镜像（`OCR_ENABLED=false`），按钮会禁用并提示在本地跑完后上传 `output/official-map/`。

---

## 3. 部署架构、镜像分层与备份恢复

### 3.1 Docker 多阶段镜像（`Dockerfile` & `compose.yaml`）

| 镜像目标 (`target`) | 包含组件 | 体积与适用场景 |
| :--- | :--- | :--- |
| `runtime` / `production`（默认） | Node.js 22 + 编译后前后端 + Playwright Chromium + Drizzle 迁移 | 轻量生产部署（`mem_limit: 768m`），关闭线上 OCR（`OCR_ENABLED=false`） |
| `ocr`（`compose.ocr.yaml`） | 在 `runtime` 基础上追加 Python 3 + `.venv` + PaddleOCR / OpenCV / OR-Tools | 需要在线上直接重新识别 PDF 地图时启用（`OCR_ENABLED=true`） |

**生产容器安全加固要点（`compose.yaml`）**：
- 以非 root 用户运行（`user: "${APP_UID}:${APP_GID}"`）、根文件系统只读（`read_only: true`）、丢弃全部 Linux Capabilities（`cap_drop: [ALL]`）、禁止提权（`no-new-privileges:true`）。
- 持久化数据通过 4 个宿主机挂载目录与 MySQL 数据卷分离：
  - `./data/storage` → `/app/storage`（社团/社交/品书/Genre 头图）
  - `./data/state` → `/app/.local`（爬虫登录态与工作目录）
  - `./data/map` → `/app/tools/booth-recognition/output/official-map`（地图识别产物）
  - `./data/ref` → `/app/ref`（OSM、PDF 与展厅变换文件）
- 启动入口 `deploy/entrypoint.mjs` 支持 5 个子命令：`serve`（启动前校验必要地图资产是否就绪）、`seed`（补齐缺失参考文件）、`migrate`（建库并跑迁移）、`browser-check`（Chromium 冒烟测试）、`admin <user> grant|revoke`。

### 3.2 本地导出与备份恢复（`deploy/`）

| 脚本 | 作用 | 包含内容 |
| :--- | :--- | :--- |
| `deploy/export-local.mjs` | 将本地开发数据打包到 `backups/export-<时间>/` 用于同步到服务器 | `database.sql`（`mysqldump --single-transaction`）、`storage.tar.gz`、`map.tar.gz`、`ref.tar.gz`（**刻意排除** `.local/crawler` 里的 Circle.ms 登录态） |
| `deploy/backup.sh` | 生产环境定时/手动备份 | 数据库与挂载目录快照 |
| `deploy/restore.sh` | 从导出包或备份包恢复生产环境 | 还原 MySQL 与目录文件 |
