# 08. 静态资源、保存格式与用途

这里的“静态资源”包括随项目提供的参考文件和运行时生成、下载的文件。**文件内容与 MySQL 索引要一起看**：数据库知道图片属于谁，文件目录保存图片本身。

## 1. 按位置总览

| 位置 | 内容 | 作用 | 是否需要持久保存 |
| --- | --- | --- | --- |
| `client/public/icons/` | `circlems.png`、`pixiv.png`、`twitter.png` | 前端外链图标，随前端构建发布。 | 随代码部署 |
| `client/dist/` | 构建后的 HTML、JS、CSS 和静态文件 | 生产环境由 Express 提供前端页面。 | 构建产物，可重新构建 |
| `ref/` | PDF、OSM、JSON 和 HTML 样本 | 地图输入、配准及解析参考。 | 地图配置需保存 |
| `tools/booth-recognition/output/official-map/` | 地图 JSON 和页面 PNG | Map、Preview、地图整理与识别检查。 | 保存整套匹配产物 |
| `tools/booth-recognition/map_recognition/west_line_cleanup.json` | JSON 参数 | 西馆地图路径识别时使用的线条清理配置，随识别工具发布。 | 随代码部署 |
| `storage/booths/` | Circle.ms 社团图 | 列表、详情、地图缩略图及 Genre 头图来源。 | 是 |
| `storage/pixiv/`、`storage/twitter/` | 作品缩略图缓存 | 社团详情画廊与预览。 | 建议与数据库一起备份 |
| `storage/shinagaki/` | 品书图片 | 已收藏社团的品书画廊。 | 建议与数据库一起备份 |
| `storage/genre-icons/index.json` | Genre 头图选择索引 | 记住自动或管理员手动选中的社团图片。 | 是，尤其是手动选择 |
| `.local/crawler/` | 爬虫状态、可能包含登录会话 | 后台采集工作状态，**不是公开资源**。 | 视部署需求保管，禁止公开 |

`storage/` 是默认媒体根目录；`MEDIA_ROOT` 可以更改它。容器部署中，宿主机 `data/storage`、`data/map`、`data/ref` 和 `data/state` 分别挂载到容器内相应位置，见 [compose.yaml](../compose.yaml)。

## 2. 参考资料 `ref/`

| 文件 | 用途 |
| --- | --- |
| `official-map.pdf` | 官方地图识别输入；它本身不是页面中直接加载的缩略图。 |
| `osm-map.osm` | OSM XML 底图；通过 `/api/map/osm-map.osm` 提供给前端。 |
| `hall-transforms.json` | 展厅落到真实地图时使用的配准参数。 |
| `hall-meta.json` | 地图识别所需的场馆名称、代码、颜色和楼层元数据。 |
| `circle-list.html`、`circle-detail.html`、`favourite-list.html` | 保存的 Circle.ms 页面样本，用于理解或测试解析；不等于实时数据。 |

具体地图格式参见 [07-map-data-formats.md](./07-map-data-formats.md)。HTML 样本可能包含个人信息，应避免随意分享。

## 3. 地图识别输出

以 `tools/booth-recognition/output/official-map/` 为根目录：

| 命名 | 格式 | 用途 |
| --- | --- | --- |
| `final.json` | JSON | Map 所需的展厅、摊位、边界、路径。 |
| `result.json` | JSON | 供 Preview 使用的详细识别结果。 |
| `step-1.json`、`step-2.json`、`block-grouping.json` | JSON | 阶段性或分组结果，供排查。 |
| `page-001.png` | PNG | 第 1 页的识别输入图。 |
| `page-001-overlay.png` | PNG | 带识别标记的输出图，供人工检查。 |
| `page-001-pdf.png` | PNG | 整页 PDF 渲染图，供地图和 Preview 叠加显示。 |
| `page-001-paths.json` | JSON | 第 1 页的路径线段，为生成馆内路网提供输入。 |

`001` 是三位页号示例，不保证每个输入页都有全部产物。站内 `/api/preview/page-NNN-pdf.png` 是公开只读资源；其他 Preview 识别产物主要用于管理员检查。生产容器启动会检查 `final.json`、`result.json` 和对应的 PDF 预览图等必要资产。

## 4. Circle.ms 社团图片

```text
storage/booths/c109/90001_1.jpg
storage/booths/c109/90001_2.png
```

- `c109`：届数；`90001`：社团详情 ID；`_1`、`_2`：该社团的图片序号。
- `booths.images` 是保存文件名的 JSON 数组文本，例如 `["90001_1.jpg","90001_2.png"]`；文件不直接存入数据库。
- 本地访问示例：`/api/booths/images/c109/90001_1.jpg`。
- 下载后按实际图片内容识别 PNG、JPEG、GIF 或 WebP；不能仅靠原始 URL 判断格式。

## 5. Pixiv、Twitter 和品书文件

| 目录及示例 | 文件名含义 | 用途及数据库对应项 |
| --- | --- | --- |
| `storage/pixiv/11001/123456789.jpg` | 画师 Pixiv 数字 ID / 作品 ID | Pixiv 缩略图；`images_pixiv`、`social_image_lists`。 |
| `storage/twitter/1450001/770001.jpg` | Twitter 数字用户 ID / 媒体 ID | Twitter 媒体缩略图；`images_twitter`、`social_image_lists`。 |
| `storage/shinagaki/1450001/770002.jpg` | Twitter 数字用户 ID / 品书媒体 ID | 品书较大尺寸图片；`social_image_lists`。 |

示例 ID 都是假设值。新文件按 `<图片ID>.<扩展名>` 保存，读取时也兼容部分带 `_p0` 的旧文件名；各接口允许的文件名略有不同。图片格式是 PNG、JPEG、GIF 或 WebP，具体以实际文件为准。

`social_image_lists` 保存带来源、检查时间及上游地址的清单，`images_pixiv` / `images_twitter` 保存画廊索引，而实际字节在磁盘上。只恢复数据库而丢失文件时，画廊可能报告缺图，需要重新采集；只保留文件也不能保证索引完整。

## 6. Genre 头图不是另一套图片

`storage/genre-icons/index.json` 是 JSON 数组索引，记录 `key`、`eventId`、`comiket`、`boothId`、`image`、`mtime`，手动选择时还可能有 `manual: true`。它指向 `storage/booths/c{届数}/` 中已有的社团图片，而不是复制一张新的头图。

例如某一类别指向 `c109/90001_1.jpg`；删除源文件后，即使 `index.json` 仍在，也无法显示该图。管理员的手动选择会优先保留，源文件缺失时可回退自动选择。

## 7. 卫星瓦片与外部图片

- **卫星底图**：浏览器请求 `/api/map/imagery/{zoom}/{row}/{col}`，服务端向 Esri World Imagery 请求 JPEG 瓦片并转发；此代码路径未将瓦片写入上述 `storage/` 目录。
- **社交媒体原图/大图**：画廊大图接口会按需向 Pixiv 或 Twitter 请求；与日常本地缩略图、品书大图是不同用途。具体流程见 [09-social-media-api-workflows.md](./09-social-media-api-workflows.md)。

## 8. 备份与隐私

本地导出脚本会打包数据库、`storage`、地图产物和指定 `ref` 文件，**不导出 Circle.ms 爬虫登录状态**。`CRAWLER_STATE_DIR/twitter-account.key` 也应另行安全备份并与数据库配套恢复，否则已有 Twitter Key 无法解密；多实例须共享该文件。备份包含用户收藏和备注，应视为私有数据；不要把数据库备份、会话或 API 凭据提交到仓库。具体操作以 [部署说明](./05-crawler-and-map-recognition.md) 和脚本为准。
