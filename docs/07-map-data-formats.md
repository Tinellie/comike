# 07. 地图数据文件与格式

地图不是一个文件：底图、展厅几何、展厅在实地的位置、社团数据分别保存，使用时再组合。本文的缩小示例仅用于解释字段，不是可直接投入生产的完整文件。

## 1. 文件如何配合

```text
ref/official-map.pdf ──识别──> result.json ──精简──> final.json
          │                          │                   │
          └──> page-NNN-pdf.png      └──> Preview 校验   │
                       │                                 │
ref/osm-map.osm ──> 会场底图  <── hall-transforms.json ──┘
                                  展厅位置校准
                                              │
                                  MySQL booths + 地图整理结果
                                              ↓
                                      Map 展示、查找与规划
```

| 文件 | 格式 | 内容及主要用途 |
| --- | --- | --- |
| `ref/official-map.pdf` | PDF | 官方地图原件；识别时的输入。 |
| `ref/osm-map.osm` | OSM XML | 建筑、道路、楼层、站点等底图及部分室外导航数据。 |
| `ref/hall-meta.json` | JSON | 东、西、南等场馆方向的代码、标记色和楼层等元数据，供识别流程使用。 |
| `ref/hall-transforms.json` | JSON | 把识别出的各展厅放到真实地图上的配准参数；管理员可保存修改。 |
| `output/official-map/result.json` | JSON | 详细识别结果，供 Preview 查看识别状态和中间图层。 |
| `output/official-map/final.json` | JSON | 精简后的展厅、岛、摊位、边界及路径；供 Map 和后端地图整理使用。 |
| `output/official-map/page-NNN-paths.json` | JSON | 某页 PDF 的路径线段，用于生成 `final.json` 中的馆内路网。 |
| `output/official-map/page-NNN*.png` | PNG | 识别用页图、标注图和 PDF 预览图，详见 [静态资源](./08-static-assets.md)。 |
| `step-1.json`、`step-2.json`、`block-grouping.json` | JSON | 识别过程中的阶段性结果，主要供检查、调试。 |

上表的 `output/official-map/` 是 `tools/booth-recognition/output/official-map/` 的简称。具体页码和是否生成某一文件由输入与识别结果决定。

## 2. `final.json`：地图主体

顶层为 `{ "halls": [...] }`。一个 hall 可覆盖多个展厅，实际文件中有 `東123`、`東7`、`西12`、`南12`；不要假定每个条目只对应一个编号。

```json
{
  "halls": [{
    "name": "東123",
    "textRotation": 0,
    "sourcePage": 1,
    "islands": [{
      "id": "p001-island-001",
      "code": "ア",
      "markers": [{ "id": "p001-i0001", "pos": { "x": 112, "y": 60 } }],
      "blocks": [{
        "id": "p001-block-0001",
        "bbox": { "x": 28, "y": 40, "width": 57, "height": 41 },
        "grid": { "rows": 1, "columns": 2 },
        "booths": [{
          "id": "p001-b00001",
          "number": "73",
          "bbox": { "x": 28, "y": 40, "width": 29, "height": 41 },
          "split": { "b": "l", "a": "r" }
        }]
      }]
    }],
    "boundary": [{ "x": 0, "y": 0 }, { "x": 100, "y": 0 }, { "x": 100, "y": 80 }],
    "labels": [{ "id": "p001-hall-001", "text": "東3/E3", "code": "E3", "pos": { "x": 508, "y": 24 } }],
    "pdfPreview": {
      "image": "page-001-pdf.png",
      "width": 3529, "height": 2494,
      "transform": [1.000915750915751, 0, 0, 1.0005681818181817, 119, 421]
    },
    "pathGraph": {
      "nodes": [{ "x": 19, "y": 37 }, { "x": 19, "y": 85 }],
      "edges": [{ "from": 0, "to": 1, "kind": "indoor" }]
    }
  }]
}
```

> 示例保留了真实字段结构，但裁剪了绝大多数岛和摊位；`grid` 对应的实际格子数量也因此被省略，不能将这段示例直接作为有效完整文件。

- **`islands` → `blocks` → `booths`**：依次是岛、岛中连续排列的块、块内整格摊位。`id` 是识别数据内部标识，不是 Circle.ms 社团 ID。
- **`bbox`**：识别图坐标中的 `x`、`y`、宽、高；原点在左上角，单位是图像像素。
- **`split`**：`l/r/t/b` 分别是左、右、上、下。上例的 `b` 在左、`a` 在右；两者是同一个 `bbox` 的两个半格。岛标、编号或 `split` 可能是 `null`，此时不能据此完成位置匹配。
- **`boundary` / `labels`**：展厅轮廓顶点与展厅文字位置。
- **`pdfPreview`**：对应哪一张整页 PDF 图，及其尺寸与六参数变换。其 `transform` 用于识别图坐标与 PDF 预览图坐标之间的对应，**不是**展厅在世界地图上的定位参数。
- **`pathGraph`**：`nodes` 是馆内或边界坐标点；`edges` 的 `from` 和 `to` 是节点数组下标，`kind` 为 `indoor` 或 `perimeter`。

例如：`bbox` 为 `x=28, width=30` 且 `split={"b":"l","a":"r"}` 时，`b` 的横向范围为 `28～43`，`a` 为 `43～58`。后端用方向、岛标、编号及后缀与 `booths` 表对照，不用几何 ID 直接当成社团 ID。

## 3. `result.json` 与阶段文件

`result.json` 包含 `schemaVersion`、`source`、`coordinateSystem`、`counts`、`processingSteps` 和 `pages` 等。每页有 `booths`、`islandMarkers`、`blocks`、`islandAssignment`、`halfBooths`、`hallOutline` 等数据；识别结果可带状态、置信度和问题原因，用于检查而不只是显示最终位置。

`step-1.json`、`step-2.json` 保存较早阶段快照；`block-grouping.json` 保存块分组结果。不要将它们当成 `final.json` 的替代品。详细字段以 [结果生成代码](../tools/booth-recognition/map_recognition/result.py) 和 [预览解析代码](../client/src/preview/data.ts) 为准。

## 4. `page-NNN-paths.json`：PDF 页面路径

```json
{
  "width": 3529,
  "height": 2494,
  "segments": [[138, 458, 138, 506], [138, 458, 554, 458]]
}
```

`segments` 每项是 `[起点x, 起点y, 终点x, 终点y]`，坐标以**整页 PDF 预览图**为准；导出时结合展厅边界和 `pdfPreview.transform`，转换成 `final.json` 的展厅坐标路网。两者的坐标系不能直接混用。

## 5. `hall-transforms.json`：展厅在真实地图上的位置

```json
{
  "schemaVersion": 1,
  "placements": [{
    "hallIndex": 0,
    "name": "東123",
    "anchor": { "latitude": 35.63103, "longitude": 139.79802 },
    "offset": { "x": -11.06, "y": -5.63 },
    "scale": 0.0568,
    "rotation": 145.99,
    "aspectRatio": 1.4138
  }]
}
```

`hallIndex` 和 `name` 对应 `final.json` 的展厅；`anchor` 是经纬度锚点，`offset`、`scale`、`rotation` 和 `aspectRatio` 用来微调实际放置。示例数字为便于阅读而取整。管理员保存时服务端会校验展厅名称与当前 `final.json` 是否匹配；更新地图后应重新检查配准。

## 6. `osm-map.osm`：OSM 格式底图

它是 XML，不是 `final.json`。典型数据由 `node`（有经纬度的点）、`way`（引用多个点构成的线或面）和 `relation`（把多个对象组织在一起）组成。`tag` 描述用途，例如 `level`、`oneway`、`outside-hall` 和场馆标记；实际解释以 [OSM 解析代码](../client/src/map/basemap/osm.ts) 为准。

```xml
<node id="1" lat="35.63" lon="139.79" />
<node id="2" lat="35.631" lon="139.79" />
<way id="10">
  <nd ref="1" /><nd ref="2" />
  <tag k="outside-hall" v="e1" />
  <tag k="level" v="1" />
</way>
```

## 7. 哪些数据不在这些文件里？

社团、每日空位、Genre 分区及用户路线在 MySQL 中：详见 [数据表文档](./06-database-schema.md)。例如同一个地图半格在星期六有社团、星期日可能是空位；`final.json` 只描述几何，不直接存每日社团名单。室外卫星底图则按需从 Esri 瓦片获取，不是 `osm-map.osm` 的内容。
