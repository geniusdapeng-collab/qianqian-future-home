// Isolated, offline Chrome smoke tests. Optional LIGHTBOX_SHOTS stores sample
// screenshots. Only synthetic fixtures generated here are passed to the picker.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('..', import.meta.url))
const kit = await build({
  stdin: {
    resolveDir: root, contents: `
      import './src/experience.css'
      import {openLightbox} from './src/lightbox.js'
      document.querySelector('#launch').onclick = () => { window.destroy = openLightbox(document.body) }
    `
  },
  bundle: true, write: false, outfile: resolve(root, 'lightbox-preview.js')
})
const asset = ext => kit.outputFiles.find(item => item.path.endsWith(ext)).text
const out = process.env.LIGHTBOX_SHOTS
if (out) await mkdir(out, { recursive: true })

async function fixture(page, name, color, mimeType, w = 960, h = 540) {
  const data = await page.evaluate(({ color, mimeType, w, h }) => {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = color
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#bead8f'
    ctx.fillRect(0, h * .75, w, h * .25)
    ctx.fillStyle = '#ede1c8'
    ctx.fillRect(w * .2, h * .16, w * .6, h * .35)
    ctx.fillStyle = '#628478'
    ctx.fillRect(w * .32, h * .34, w * .27, h * .17)
    ctx.fillStyle = '#c3794d'
    ctx.beginPath()
    ctx.arc(w * .62, h * .28, h * .066, 0, Math.PI * 2)
    ctx.fill()
    return canvas.toDataURL(mimeType).split(',')[1]
  }, { color, mimeType, w, h })
  return { name, mimeType, buffer: Buffer.from(data, 'base64') }
}

async function verifyDownload(page) {
  const waiting = page.waitForEvent('download')
  await page.click('[data-lb=save]')
  const download = await waiting
  assert.match(download.suggestedFilename(), /^未来家-照片对比-\d+\.png$/)
  const bytes = []
  for await (const chunk of await download.createReadStream()) bytes.push(chunk)
  const buffer = Buffer.concat(bytes)
  assert.equal(buffer.toString('hex', 0, 8), '89504e470d0a1a0a')
  const pixels = await page.evaluate(async data => {
    const binary = Uint8Array.from(atob(data), c => c.charCodeAt(0))
    const image = await createImageBitmap(new Blob([binary]))
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    image.close()
    const rgb = x => [...ctx.getImageData(x, 4, 1, 1).data].slice(0, 3)
    return [canvas.width, canvas.height, rgb(710), rgb(720), rgb(730)]
  }, buffer.toString('base64'))
  assert.deepEqual(pixels, [960, 540, [236, 222, 198], [255, 255, 255], [48, 78, 65]])
}

const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  for (const [width, height] of [[1440, 900], [390, 844], [320, 667], [844, 390]]) {
    const touch = width < 900, reduced = width === 320
    const page = await browser.newPage({
      offline: true, hasTouch: touch, viewport: { width, height },
      reducedMotion: reduced ? 'reduce' : 'no-preference'
    })
    page.setDefaultTimeout(6000)
    const errors = [], requests = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', r => requests.push(r.url()))
    await page.setContent('<!doctype html><html lang="zh"><meta name="viewport" content="width=device-width"><button id="launch">打开</button></html>')
    await page.addStyleTag({ content: asset('.css') })
    await page.addScriptTag({ content: asset('.js') })
    const launch = () => page.click('#launch')
    const close = () => page.click('[data-lb=close]')
    const dialog = page.locator('.fh-lightbox')
    const file = dialog.locator('[type=file]'), slider = dialog.locator('[type=range]')
    const status = dialog.locator('.lb-status')
    const left = dialog.getByLabel('左图', { exact: true }), right = dialog.getByLabel('右图', { exact: true })
    const settled = () => page.waitForSelector('.fh-lightbox[aria-busy=false]')
    const shot = async key => {
      assert.ok(await dialog.evaluate(d => d.scrollWidth <= d.clientWidth + 1 && d.scrollHeight <= d.clientHeight + 1), key + ' overflows')
      if (out) await page.screenshot({ path: resolve(out, width + '-' + key + '.png') })
    }
    const light = await fixture(page, '奶白日间.png', '#ecdec6', 'image/png')
    const dark = await fixture(page, '墨绿晚间.png', '#304e41', 'image/png')
    const webp = await fixture(page, '朝向<图>&很长很长的文件名用于复核手机显示.webp', '#9e7232', 'image/webp')
    const jpeg = await fixture(page, '竖图.jpg', '#7f544e', 'image/jpeg', 1230, 2460)
    await launch()
    await shot('empty')
    const waiting = page.waitForEvent('filechooser')
    await page.click('[data-lb=open]')
    const chooser = await waiting
    assert.ok(chooser.isMultiple())
    await chooser.setFiles([light, dark, jpeg, webp, light, dark, jpeg, webp])
    await settled()
    assert.equal(await left.locator('option').count(), 8, await status.textContent())
    assert.equal(await slider.inputValue(), '500')
    assert.equal(await file.inputValue(), '')
    await shot('pair')
    await left.selectOption('3')
    assert.equal(await right.inputValue(), '1')
    await right.selectOption('3')
    assert.equal(await left.inputValue(), '1')
    await page.click('[data-lb=swap]')
    assert.equal(await left.inputValue(), '3')
    await left.selectOption('2')
    assert.match(await status.textContent(), /居中留边.*1024 × 2048/)
    await shot('portrait')
    await left.selectOption('0')
    const box = await slider.boundingBox(), x = box.x + box.width * .75, y = box.y + box.height * .5
    assert.ok(box.width > 160 && box.height > 80)
    if (touch) await page.touchscreen.tap(x, y)
    else {
      await page.mouse.move(box.x + box.width / 2, y)
      await page.mouse.down()
      await page.mouse.move(x, y, { steps: 5 })
      await page.mouse.up()
    }
    assert.ok(Math.abs(Number(await slider.inputValue()) - 750) < 12, await slider.inputValue())
    await slider.press('Home')
    assert.equal(await slider.inputValue(), '0')
    await slider.press('End')
    assert.equal(await slider.inputValue(), '1000')
    await page.click('[data-lb=play]')
    await page.waitForFunction(() => +document.querySelector('[type=range]').value < 995)
    await slider.press('ArrowLeft')
    assert.equal(await dialog.locator('[data-lb=play]').getAttribute('aria-pressed'), 'false')
    await slider.fill('750')
    if (!touch) {
      await page.evaluate(() => {
        const original = HTMLCanvasElement.prototype.toBlob
        HTMLCanvasElement.prototype.toBlob = callback => {
          HTMLCanvasElement.prototype.toBlob = original
          callback(null)
        }
      })
      await page.click('[data-lb=save]')
      assert.match(await status.textContent(), /保存失败/)
      assert.equal(await slider.isEnabled(), true)
    }
    await verifyDownload(page)
    await page.keyboard.press('Escape')
    assert.equal(await dialog.count(), 0)
    await launch()
    assert.equal(await left.locator('option').count(), 0)
    await file.setInputFiles([light, dark])
    await settled()
    if (!touch) {
      async function rejected(files, match) {
        await file.setInputFiles(files)
        await settled()
        assert.match(await status.textContent(), match)
        assert.equal(await left.locator('option').count(), 2)
        assert.equal(await slider.isEnabled(), true)
      }
      const fake = { ...light, buffer: Buffer.from('<svg width="10" height="10"></svg>') }
      await rejected([light], /2–8/)
      await rejected(Array(9).fill(light), /2–8/)
      await rejected([fake, dark], /静态图片/)
      await rejected([{ ...light, buffer: Buffer.alloc(0) }, dark], /静态图片/)
      const animated = Buffer.from(light.buffer)
      animated.write('acTL', 37)
      await rejected([{ ...light, buffer: animated }, dark], /动图/)
      await rejected([{ ...light, buffer: light.buffer.subarray(0, 64) }, dark], /解码/)
      const size = (w, h) => {
        const buffer = Buffer.from(light.buffer)
        buffer.writeUInt32BE(w, 16)
        buffer.writeUInt32BE(h, 20)
        return { ...light, buffer }
      }
      await rejected([size(8193, 3), dark], /8192/)
      await rejected([size(6000, 4001), dark], /2400/)
      await rejected(Array(5).fill(size(6000, 4000)), /9600/)
      for (const [count, mb, expected] of [[2, 17, /16 MiB/], [5, 13, /64 MiB/]]) {
        await file.evaluate((input, [count, mb]) => {
          const dt = new DataTransfer()
          const blob = new Blob([new Uint8Array(mb * 1024 * 1024)])
          for (let i = 0; i < count; i++) dt.items.add(new File([blob], i + '.png'))
          input.files = dt.files
          input.dispatchEvent(new Event('change'))
        }, [count, mb])
        await settled()
        assert.match(await status.textContent(), expected)
      }
      await file.setInputFiles([jpeg, webp])
      await settled()
      assert.match(await status.textContent(), /1024 × 2048/)
    }
    await close()
    assert.equal(await dialog.count(), 0)
    await launch()
    if (!touch) {
      // Delay a single decode until after close. The resulting bitmap must
      // also be closed, even though the view was already removed.
      await page.evaluate(() => {
        const create = window.createImageBitmap
        window.createImageBitmap = async (...args) => {
          window.createImageBitmap = create
          window.pendingBitmap = await create(...args)
          return new Promise(resolve => { window.resumeDecode = () => resolve(window.pendingBitmap) })
        }
      })
      await file.setInputFiles([light, dark])
      await page.waitForFunction(() => !!window.resumeDecode)
      assert.ok(await dialog.locator('[data-lb=open]').isDisabled())
      await close()
      await page.evaluate(() => window.resumeDecode())
      await page.waitForFunction(() => window.pendingBitmap.width === 0)
      assert.equal(await dialog.count(), 0)
      await launch()
    }
    await page.evaluate(() => { window.destroy(); window.destroy() })
    assert.equal(await dialog.count(), 0)
    assert.deepEqual(requests, [])
    assert.deepEqual(errors, [])
    console.log('PASS', width, height, 'offline picker, pair selection, slider, PNG pixels, repeated close')
    await page.close()
  }
} finally { await browser.close() }
