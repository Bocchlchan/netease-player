export async function cropImageToSquareDataUrl(
  file: File,
  minSize: number,
  maxSize: number,
): Promise<{ dataUrl: string; ext: 'jpg' | 'png'; size: number }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择图片文件')
  }
  const bitmap = await createImageBitmap(file)
  try {
    const side = Math.min(bitmap.width, bitmap.height)
    const size = Math.min(maxSize, Math.max(minSize, side))
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法处理图片')
    ctx.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      size,
      size,
    )
    const ext = file.type === 'image/png' ? 'png' : 'jpg'
    const dataUrl = canvas.toDataURL(ext === 'png' ? 'image/png' : 'image/jpeg', 0.92)
    return { dataUrl, ext, size }
  } finally {
    bitmap.close()
  }
}
