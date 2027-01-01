import assert from 'node:assert/strict'
import test from 'node:test'
import { loadPhotos, photoDownloads } from '../src/photos.js'

// Synthetic headers isolate preflight from the browser decoder. Actual compressed
// photos, output pixels and native downloads are covered by lightbox.browser.mjs.
const MiB = 1024 * 1024
const photo = (bytes, type = 'image/png', name = '房间<图>&.png') => new File([bytes], name, { type })
const options = () => ({ closed: () => false, report: message => assert.ok(message) })

function png(width = 23, height = 19, bytes = 61) {
  const buffer = Buffer.alloc(bytes)
  buffer.write('89504e470d0a1a0a0000000d49484452', 'hex')
  buffer.writeUInt32BE(width, 16)
  buffer.writeUInt32BE(height, 20)
  buffer.writeUInt32BE(bytes - 57, 33)
  buffer.write('IDATacTL', 37) // Animation marker in data is harmless.
  buffer.write('IEND', bytes - 8)
  return buffer
}

function jpeg(width, height) {
  const bytes = Buffer.from('ffd8ffe10006ffc00008ffffc2000b080000000001011100ffda0008010100003f0011ffd9', 'hex')
  bytes.writeUInt16BE(height, 16)
  bytes.writeUInt16BE(width, 18)
  return photo(bytes, 'image/jpeg', '客厅.jpg')
}

function webp(...chunks) {
  const riff = Buffer.concat([Buffer.from('RIFF0000WEBP'), ...chunks.map(([tag, data]) => {
    const chunk = Buffer.alloc(8 + data.length + (data.length & 1))
    chunk.write(tag)
    chunk.writeUInt32LE(data.length, 4)
    data.copy(chunk, 8)
    return chunk
  })])
  riff.writeUInt32LE(riff.length - 8, 4)
  return photo(riff, 'image/webp', '房间.webp')
}

function lossless(width, height) {
  const frame = Buffer.alloc(5)
  frame[0] = 0x2f
  frame.writeUInt32LE((width - 1) | ((height - 1) << 14), 1)
  return ['VP8L', frame]
}

const extended = ['VP8X', Buffer.from([0, 0, 0, 0, 22, 0, 0, 18, 0, 0])]
const lossy = ['VP8 ', Buffer.from('1000009d012a17001300', 'hex')]
const small = photo(png())

function replace(t, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { value, configurable: true })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, key, original)
    else delete globalThis[key]
  })
}

function decoder(t, next) {
  const bitmaps = []
  replace(t, 'createImageBitmap', async (source, resize) => {
    const [width, height] = await next(bitmaps.length, resize, source)
    const image = { width, height, closes: 0, close() { this.closes++ } }
    bitmaps.push(image)
    return image
  })
  return bitmaps
}

test('all headers and group limits are checked before any decode', async t => {
  let calls = 0
  replace(t, 'createImageBitmap', () => { calls++ })
  const large = photo(png(6000, 4000))
  const exact = { size: 16 * MiB }
  for (const [files, message] of [
    [[], /2–8/], [[small], /2–8/], [Array(9).fill(small), /2–8/],
    [[small, { size: 16 * MiB + 1 }], /16 MiB/],
    [[exact, exact, exact, exact, { size: 1 }], /64 MiB/],
    [[small, photo(png(8193, 1))], /8192/], [[small, jpeg(6000, 4001)], /2400/],
    [[large, large, large, large, photo(png(1, 1))], /9600/],
    [[small, webp(extended, lossless(8193, 1))], /8192/]
  ]) await assert.rejects(loadPhotos(files, options()), message)
  assert.equal(calls, 0)
})

test('accepts inclusive per-file and total pixel and byte limits', async t => {
  const file = photo(png(6000, 4000, 16 * MiB))
  const images = decoder(t, (_, resize) => resize ? [resize.resizeWidth, resize.resizeHeight] : [6000, 4000])
  const imported = await loadPhotos(Array(4).fill(file), options())
  for (const { image } of imported) {
    assert.deepEqual([image.width, image.height], [2048, 1365])
    image.close()
  }
  assert.equal(images.length, 8)
  assert.ok(images.every(image => image.closes === 1))
})

test('rejects disguised, truncated, empty, corrupt, and animated images', async t => {
  let calls = 0
  replace(t, 'createImageBitmap', () => { calls++ })
  const apng = kind => {
    const data = png()
    data.write(kind, 37)
    return photo(data)
  }
  for (const [file, reason] of [
    [photo(''), /静态图片/], [photo('<svg width="80"/>'), /静态图片/],
    [photo(png(), 'image/jpeg'), /静态图片/], [photo(png(0, 1)), /解码/],
    [photo(png().subarray(0, 52)), /解码/],
    [photo(Buffer.from('ffd8ffe0000100000000ffd9', 'hex'), 'image/jpeg'), /解码/],
    [webp(extended, lossless(3, 2)), /解码/], [webp(lossy, lossy), /解码/],
    [webp(['VP8 ', Buffer.alloc(10)]), /解码/], [webp(['VP8L', Buffer.alloc(5)]), /解码/],
    [apng('acTL'), /动图/], [apng('fcTL'), /动图/], [apng('fdAT'), /动图/],
    [webp(['VP8X', Buffer.from([2, 0, 0, 0, 0, 0, 0, 0, 0, 0])]), /动图/],
    [webp(extended, ['ANIM', Buffer.alloc(6)]), /动图/], [webp(lossy, ['ANMF', Buffer.alloc(0)]), /动图/]
  ]) await assert.rejects(loadPhotos([small, file], options()), reason)
  assert.equal(calls, 0)
})

test('preserves selection order, repeated and special names, and rotated JPEG axes', async t => {
  const files = [small, jpeg(2460, 1230), webp(extended, lossy), webp(lossless(23, 19)),
    small, webp(lossy), photo(png(), ''), photo(png(8192, 1))]
  const messages = []
  const images = decoder(t, (_, resize, source) => {
    if (resize) return [resize.resizeWidth, resize.resizeHeight]
    if (source === files[1]) return [1230, 2460]
    if (source === files[7]) return [8192, 1]
    return [23, 19]
  })
  const result = await loadPhotos(files, { ...options(), report: text => messages.push(text) })
  assert.deepEqual(result.map(x => x.name), files.map(x => x.name))
  assert.deepEqual(result.map(({ image }) => [image.width, image.height]),
    [[23, 19], [1024, 2048], [23, 19], [23, 19], [23, 19], [23, 19], [23, 19], [2048, 1]])
  assert.match(messages.at(-1), /8 \/ 8/)
  assert.equal(images.filter(img => img.closes).length, 2)
  for (const { image } of result) image.close()
  assert.ok(images.every(img => img.closes === 1))
})

test('permission denial and cancellation while reading prevent decoding', async t => {
  let calls = 0, closed = false
  replace(t, 'createImageBitmap', () => { calls++ })
  const denied = { size: 1, arrayBuffer() { throw new Error('Access denied') } }
  await assert.rejects(loadPhotos([small, denied], options()), /读取.*权限/)
  const delayed = { size: small.size, arrayBuffer() { closed = true; return small.arrayBuffer() } }
  await assert.rejects(loadPhotos([delayed, small], { ...options(), closed: () => closed }), /关闭/)
  assert.equal(calls, 0)
})

for (const stage of ['decode', 'resize']) {
  for (const issue of ['cancel', 'failure', 'wrong dimensions']) {
    test(`${stage} ${issue} releases previous, pending, and full bitmaps exactly once`, async t => {
      let closed = false
      const images = decoder(t, (index, resize) => {
        if (!index) return [23, 19]
        if (!resize && stage === 'resize') return [3000, 1500]
        if (issue === 'failure') throw new Error('Native failure')
        if (issue === 'wrong dimensions') return [42, 78]
        closed = true
        return resize ? [2048, 1024] : [3000, 1500]
      })
      await assert.rejects(loadPhotos([small, photo(png(3000, 1500))], { ...options(), closed: () => closed }),
        issue === 'cancel' ? /关闭/ : /解码/)
      assert.equal(images.length, (stage === 'resize' ? 3 : 2) - Number(issue === 'failure'))
      assert.ok(images.every(image => image.closes === 1))
    })
  }
}

test('two overlapping imports do not share cancellation or bitmap ownership', async t => {
  let resume, closed = false
  const first = photo(png())
  const images = decoder(t, async (_, resize, source) => {
    if (source === first) await new Promise(resolve => { resume = resolve })
    return [23, 19]
  })
  const pending = loadPhotos([first, small], { ...options(), closed: () => closed })
  const other = await loadPhotos([small, small], options())
  closed = true
  resume()
  await assert.rejects(pending, /关闭/)
  assert.deepEqual(images.map(image => image.closes), [0, 0, 1])
  for (const { image } of other) image.close()
})

test('PNG downloads release URLs on timer, close and click failure', t => {
  const urls = [], removed = [], timers = new Set(), revoked = [], names = []
  let blocked = false
  replace(t, 'document', {
    body: { append(link) { urls.push(link.href) } },
    createElement: tag => {
      assert.equal(tag, 'a')
      return {
        click() {
          if (blocked) throw new Error('Blocked')
          names.push(this.download)
        },
        remove() { removed.push(this.href) }
      }
    }
  })
  replace(t, 'URL', { createObjectURL: () => 'blob:' + urls.length, revokeObjectURL: url => revoked.push(url) })
  replace(t, 'setTimeout', (callback, delay) => {
    assert.equal(delay, 60_000)
    timers.add(callback)
    return callback
  })
  replace(t, 'clearTimeout', id => timers.delete(id))
  const downloads = photoDownloads()
  assert.throws(() => downloads.save(null), /保存失败/)
  assert.throws(() => downloads.save(jpeg(1, 1)), /保存失败/)
  downloads.save(small)
  downloads.save(small)
  assert.equal(timers.size, 2)
  assert.equal(names.length, 2)
  for (const name of names) assert.match(name, /^未来家-照片对比-\d+\.png$/)
  timers.values().next().value()
  assert.deepEqual(revoked, ['blob:0'])
  blocked = true
  assert.throws(() => downloads.save(small), /保存失败/)
  assert.deepEqual(revoked, ['blob:0', 'blob:2'])
  downloads.dispose()
  downloads.dispose()
  assert.equal(timers.size, 0)
  assert.deepEqual(revoked, ['blob:0', 'blob:2', 'blob:1'])
  assert.deepEqual(removed, urls)
  assert.throws(() => downloads.save(small), /保存失败/)
})
