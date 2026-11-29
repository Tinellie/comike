import { islandSegments } from './romanization'

type TextContext = Pick<CanvasRenderingContext2D, 'font' | 'textAlign' | 'textBaseline' | 'fillText' | 'save' | 'restore'> & {
  measureText: (text: string) => Pick<TextMetrics, 'width'>
}

export function drawIslandAnnotations(context: TextContext, text: string, x: number, y: number, fontSize: number) {
  const segments = islandSegments(text)
  if (!segments.some(segment => segment.reading !== null)) return
  const width = context.measureText(text).width
  const left = context.textAlign === 'center' ? x - width / 2
    : context.textAlign === 'right' || context.textAlign === 'end' ? x - width : x
  const top = context.textBaseline === 'middle' ? y - fontSize / 2 : y
  let offset = 0
  for (const segment of segments) {
    const segmentWidth = context.measureText(segment.text).width
    if (segment.reading) {
      context.save()
      context.font = `${fontSize * 0.55}px Arial, sans-serif`
      context.textAlign = 'center'
      context.textBaseline = 'bottom'
      context.fillText(segment.reading, left + offset + segmentWidth / 2, top - 1)
      context.restore()
    }
    offset += segmentWidth
  }
}
