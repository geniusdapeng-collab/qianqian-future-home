// Inspect container boundaries before creating any bitmap. The browser handles
// decompression and EXIF orientation once the whole batch fits the limits.
const MiB = 1024 * 1024
const previewEdge = 2048
const unsupported = '请选择 JPG、PNG 或 WebP 静态图片。'
const animated = '不支持动图，请选择静态图片。'
const damaged = '图片解码失败，请检查文件是否完整。'

class PhotoError extends Error {}

function requirePhoto(ok, message = damaged) {
  if (!ok) throw new PhotoError(message)
}

function dimensions(width, height) {
  requirePhoto(width > 0 && height > 0)
  requirePhoto(Math.max(width, height) <= 8192, '图片任一边不能超过 8192 像素。')
  requirePhoto(width * height <= 24_000_000, '单张图片不能超过 2400 万像素。')
  return { width, height }
}

function tag(view, offset) {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1),
    view.getUint8(offset + 2), view.getUint8(offset + 3))
}

// PNG 3, sections 5 and 11. Only inspect chunk names at chunk boundaries.
function pngSize(view) {
  requirePhoto(view.byteLength >= 33 && view.getUint32(8) === 13 && tag(view, 12) === 'IHDR')
  const size = dimensions(view.getUint32(16), view.getUint32(20))
  let data = false
  for (let pos = 33; pos + 12 <= view.byteLength;) {
    const kind = tag(view, pos + 4)
    const length = view.getUint32(pos)
    pos += 12 + length
    requirePhoto(pos <= view.byteLength && kind !== 'IHDR')
    requirePhoto(kind !== 'acTL' && kind !== 'fcTL' && kind !== 'fdAT', animated)
    if (kind === 'IDAT' && length) data = true
    if (kind === 'IEND') {
      requirePhoto(data && !length && pos === view.byteLength)
      return size
    }
  }
  throw new PhotoError(damaged)
}

// ITU-T T.81, Annex B. Segment length includes its own two bytes. Stop at
// the first scan so that compressed data and embedded thumbnails are skipped.
function jpegSize(view) {
  let frame
  let pos = 2
  while (pos < view.byteLength) {
    requirePhoto(view.getUint8(pos++) === 0xff)
    while (pos < view.byteLength && view.getUint8(pos) === 0xff) pos++
    requirePhoto(pos + 3 <= view.byteLength)
    const marker = view.getUint8(pos++)
    const length = view.getUint16(pos)
    requirePhoto(length >= 2 && pos + length <= view.byteLength)
    if (marker === 0xda) {
      requirePhoto(frame && length >= 8 && pos + length < view.byteLength - 2)
      requirePhoto(view.getUint16(view.byteLength - 2) === 0xffd9)
      return frame
    }
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc9, 0xca, 0xcb].includes(marker)) {
      requirePhoto(!frame && length >= 11 && length === 8 + 3 * view.getUint8(pos + 7))
      frame = dimensions(view.getUint16(pos + 5), view.getUint16(pos + 3))
    } else {
      requirePhoto(marker === 0xc4 || marker === 0xcc || marker === 0xdb || marker === 0xdd ||
        (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)
    }
    pos += length
  }
  throw new PhotoError(damaged)
}

// RFC 9649. Extended still images have a VP8X canvas and a separate
// compressed frame. Check both so a small canvas cannot hide a huge frame.
function webpSize(view) {
  requirePhoto(view.getUint32(4, true) + 8 === view.byteLength)
  let canvas, frame
  for (let pos = 12; pos < view.byteLength;) {
    requirePhoto(pos + 8 <= view.byteLength)
    const kind = tag(view, pos)
    const length = view.getUint32(pos + 4, true)
    const start = pos + 8
    pos = start + length + (length & 1)
    requirePhoto(pos <= view.byteLength)
    requirePhoto(kind !== 'ANIM' && kind !== 'ANMF', animated)
    if (kind === 'VP8X') {
      requirePhoto(start === 20 && length === 10)
      requirePhoto(!(view.getUint8(start) & 2), animated)
      const side = i => 1 + view.getUint16(i, true) + 65536 * view.getUint8(i + 2)
      canvas = dimensions(side(start + 4), side(start + 7))
    } else if (kind === 'VP8L') {
      requirePhoto(!frame && length >= 5 && view.getUint8(start) === 0x2f)
      const bits = view.getUint32(start + 1, true)
      requirePhoto((bits >>> 29) === 0)
      frame = dimensions(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff))
    } else if (kind === 'VP8 ') {
      requirePhoto(!frame && length >= 10 && !(view.getUint8(start) & 1))
      requirePhoto(view.getUint16(start + 3) === 0x9d01 && view.getUint8(start + 5) === 0x2a)
      frame = dimensions(view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff)
    }
  }
  requirePhoto(frame && (!canvas || (canvas.width === frame.width && canvas.height === frame.height)))
  return frame
}

async function inspect(file) {
  let buffer
  try {
    buffer = await file.arrayBuffer()
  } catch (cause) {
    throw new PhotoError('无法读取照片，请检查文件访问权限后重试。', { cause })
  }
  const view = new DataView(buffer)
  requirePhoto(view.byteLength === file.size && view.byteLength >= 12, unsupported)
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    requirePhoto(!file.type || file.type === 'image/png', unsupported)
    return pngSize(view)
  }
  if (view.getUint16(0) === 0xffd8) {
    requirePhoto(!file.type || file.type === 'image/jpeg' || file.type === 'image/jpg', unsupported)
    return jpegSize(view)
  }
  if (tag(view, 0) === 'RIFF' && tag(view, 8) === 'WEBP') {
    requirePhoto(!file.type || file.type === 'image/webp', unsupported)
    return webpSize(view)
  }
  throw new PhotoError(unsupported)
}

export async function loadPhotos(files, { closed, report }) {
  requirePhoto(files.length >= 2 && files.length <= 8, '请一次选择 2–8 张照片。')
  let bytes = 0
  for (const file of files) {
    requirePhoto(file.size > 0, unsupported)
    requirePhoto(file.size <= 16 * MiB, '每张照片不能超过 16 MiB。')
    bytes += file.size
  }
  requirePhoto(bytes <= 64 * MiB, '整组照片不能超过 64 MiB。')

  const checkOpen = () => requirePhoto(!closed(), '照片对比已关闭，已取消导入。')
  const sizes = []
  let pixels = 0
  checkOpen()
  for (const file of files) {
    report(`正在检查照片 ${sizes.length + 1} / ${files.length}`)
    checkOpen()
    const size = await inspect(file)
    checkOpen()
    pixels += size.width * size.height
    requirePhoto(pixels <= 96_000_000, '整组照片不能超过 9600 万像素。')
    sizes.push(size)
  }

  const result = []
  let current
  try {
    for (const [i, file] of files.entries()) {
      report(`正在解码照片 ${i + 1} / ${files.length}`)
      checkOpen()
      current = await createImageBitmap(file)
      checkOpen()
      const { width, height } = dimensions(current.width, current.height)
      const size = sizes[i]
      // EXIF orientation can swap axes, but cannot change the pixel count.
      requirePhoto((width === size.width && height === size.height) ||
        (width === size.height && height === size.width))
      const factor = previewEdge / Math.max(width, height)
      if (factor < 1) {
        const resizeWidth = Math.max(1, Math.round(width * factor))
        const resizeHeight = Math.max(1, Math.round(height * factor))
        const full = current
        current = await createImageBitmap(full, { resizeWidth, resizeHeight, resizeQuality: 'high' })
        full.close()
        checkOpen()
        requirePhoto(current.width === resizeWidth && current.height === resizeHeight)
      }
      result.push({ name: file.name, image: current })
      current = undefined
    }
    return result
  } catch (cause) {
    current?.close()
    for (const { image } of result) image.close()
    if (cause instanceof PhotoError) throw cause
    throw new PhotoError(damaged, { cause })
  }
}

export function photoDownloads() {
  const pending = new Map()
  let disposed = false
  function release(url) {
    clearTimeout(pending.get(url))
    pending.delete(url)
    URL.revokeObjectURL(url)
  }
  return {
    save(blob) {
      requirePhoto(!disposed && blob?.type === 'image/png' && blob.size > 0, '保存失败，请重新生成 PNG。')
      const link = document.createElement('a')
      let url
      try {
        url = URL.createObjectURL(blob)
        link.href = url
        link.download = `未来家-照片对比-${Date.now()}.png`
        document.body.append(link)
        link.click()
        if (disposed) release(url)
        else pending.set(url, setTimeout(() => release(url), 60_000))
      } catch (cause) {
        if (url) release(url)
        throw new PhotoError('保存失败，请检查浏览器下载权限。', { cause })
      } finally {
        link.remove()
      }
    },
    dispose() {
      disposed = true
      for (const url of pending.keys()) release(url)
    }
  }
}
