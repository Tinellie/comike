export function boothImageNames(row: { id: string; images: string }): string[] {
  const images: unknown = JSON.parse(row.images)
  if (!Array.isArray(images) || !images.every((name: unknown): name is string =>
    typeof name === 'string' && /^\d+_[1-9]\d*\.(png|jpe?g|gif|webp)$/i.test(name) && name.startsWith(`${row.id}_`))) {
    throw new Error(`Booth ${row.id} 的图片文件名数组无效`)
  }
  return images
}
