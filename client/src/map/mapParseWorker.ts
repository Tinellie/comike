import { parseOsmXml } from './basemap/osm'
import { parseHalls, parseHallTransforms } from './hall/halls'

interface ParseRequest {
  osmText: string
  finalData: unknown
  transformData: unknown
}

self.onmessage = (event: MessageEvent<ParseRequest>) => {
  try {
    const { osmText, finalData, transformData } = event.data
    const data = parseOsmXml(osmText)
    const halls = parseHalls(finalData)
    const transforms = parseHallTransforms(transformData, halls)
    self.postMessage({ ok: true, data, halls, transforms })
  } catch (reason) {
    self.postMessage({
      ok: false,
      message: reason instanceof Error ? reason.message : '地图数据解析失败',
    })
  }
}
