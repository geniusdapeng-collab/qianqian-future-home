import { icon } from './icons.js'
import './lightbox.css'

const MiB = 1024 * 1024
const invalid = '请使用完整的 JPG、PNG 或 WebP 静态图片'
const tooLarge = '单张上限为 2400 万像素，长边不超过 8192 像素'

// Check the encoded dimensions before asking the browser to allocate a bitmap.
// A suffix or MIME type alone cannot identify a photo or limit its decoded size.
function dimensions(buffer) {
  const data = new DataView(buffer), n = data.byteLength
  const byte = offset => data.getUint8(offset)
  const word = offset => data.getUint16(offset)
  const tag = i => String.fromCharCode(byte(i), byte(i + 1), byte(i + 2), byte(i + 3))
  if (n < 26) throw Error(invalid)
  if (data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a &&
      data.getUint32(8) === 13 && tag(12) === 'IHDR') {
    for (let i = 33; i + 12 <= n; i += data.getUint32(i) + 12) {
      if (tag(i + 4) === 'acTL') throw Error('请先将动图导出为单张静态图片')
      if (tag(i + 4) === 'IDAT') return [data.getUint32(16), data.getUint32(20)]
    }
  }
  if (word(0) === 0xffd8) {
    let i = 2
    while (i + 9 <= n && byte(i) === 255) {
      while (i < n && byte(i) === 255) i++
      if (i + 8 > n) break
      const marker = byte(i++), length = word(i)
      if (length < 2 || i + length > n || marker === 0xda || marker === 0xd9) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8) {
        return [word(i + 5), word(i + 3)]
      }
      i += length
    }
  }
  if (tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    let canvas
    for (let i = 12; i + 8 <= n;) {
      const chunk = tag(i), size = data.getUint32(i + 4, true), start = i + 8
      if (start + size > n) break
      if (chunk === 'VP8X' && size === 10) {
        if (byte(start) & 2) throw Error('请先将动图导出为单张静态图片')
        const read24 = at => data.getUint16(at, true) + 65536 * byte(at + 2)
        canvas = [read24(start + 4) + 1, read24(start + 7) + 1]
      }
      let frame
      if (chunk === 'VP8 ' && size >= 10 && word(start + 3) === 0x9d01 && byte(start + 5) === 0x2a) {
        frame = [data.getUint16(start + 6, true) & 0x3fff, data.getUint16(start + 8, true) & 0x3fff]
      } else if (chunk === 'VP8L' && size >= 5 && byte(start) === 0x2f) {
        const bits = data.getUint32(start + 1, true)
        frame = [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]
      }
      if (frame) {
        if (canvas && canvas.some((v, k) => frame[k] !== v)) break
        return frame
      }
      i = start + size + (size & 1)
    }
  }
  throw Error(invalid)
}

async function decode(file, expectedPixels) {
  let image
  try {
    image = await createImageBitmap(file)
    const { width, height } = image
    if (width * height !== expectedPixels || Math.max(width, height) > 8192) throw Error(invalid)
    const scale = 2048 / Math.max(width, height)
    if (scale >= 1) return image
    const reduced = await createImageBitmap(image, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: 'high'
    })
    image.close()
    return reduced
  } catch (error) {
    image?.close()
    throw Error('图片解码失败，请重新导出静态图片', { cause: error })
  }
}

function layer(photo, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('浏览器无法绘图，请缩小图片后重试')
  const scale = Math.min(width / photo.width, height / photo.height)
  const w = photo.width * scale, h = photo.height * scale
  ctx.fillStyle = '#f4f3ed'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(photo, (width - w) / 2, (height - h) / 2, w, h)
  return canvas
}

function release(images) {
  for (const item of images) item.image.close()
  images.length = 0
}

function markup() {
  return `
    <header>
      <h2>对比照片</h2>
      <button data-lb="replace" hidden>重新导入</button>
      <button data-lb="close" aria-label="关闭照片对比">${icon('X', 21)}</button>
    </header>
    <input type="file" multiple hidden accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp">
    <section class="lb-empty">
      <svg viewBox="0 0 294 158" width="294" height="158" aria-hidden="true">
        <defs>
          <g id="lb-interior">
            <rect width="294" height="158" rx="14" fill="var(--wall)"/>
            <path d="M19 0h78v115H19z" fill="var(--light)"/>
            <path d="M57 0v115M19 37h78" stroke="var(--wall)" stroke-width="4"/>
            <path d="M0 111h294v33q0 14-14 14H14Q0 158 0 144Z" fill="var(--floor)"/>
            <ellipse cx="145" cy="130" rx="110" ry="10" fill="var(--light)" opacity=".52"/>
            <path d="M157 17h50v42h-50z" fill="var(--frame)"/>
            <path d="M161 21h42v34h-42z" fill="var(--light)"/>
            <circle cx="188" cy="32" r="7" fill="#d49766"/>
            <path d="M161 51l16-17 16 12 10-5v14h-42z" fill="var(--sofa)"/>
            <path d="M246 0v40M79 105v22m129-22v22" stroke="var(--frame)" stroke-width="4"/>
            <circle cx="246" cy="45" r="14" fill="#fff1bd"/>
            <rect x="73" y="73" width="141" height="33" rx="10" fill="var(--sofa)"/>
            <rect x="64" y="89" width="160" height="34" rx="10" fill="var(--sofa)"/>
            <rect x="80" y="98" width="128" height="12" rx="6" fill="var(--light)" opacity=".32"/>
            <rect x="91" y="78" width="24" height="20" rx="4" fill="var(--light)" transform="rotate(-12 103 88)"/>
            <rect x="174" y="78" width="24" height="20" rx="4" fill="#d49766" transform="rotate(11 186 88)"/>
          </g>
          <clipPath id="lb-half"><rect width="147" height="158"/></clipPath>
        </defs>
        <use href="#lb-interior" class="lb-dusk"/>
        <use href="#lb-interior" class="lb-dawn" clip-path="url(#lb-half)"/>
        <path d="M147 0v158" stroke="white" stroke-width="2"/>
        <circle cx="147" cy="79" r="13" fill="white"/>
        <path d="M144 75l-4 4 4 4m6-8 4 4-4 4" fill="none" stroke="#264839" stroke-width="2"/>
      </svg>
      <h3>同一视角，看看哪里变了</h3>
      <p>一次选择 2–8 张同机位照片或效果图<br>支持 JPG、PNG 和 WebP</p>
      <button data-lb="open" class="lb-strong" autofocus>${icon('FolderOpen')}选择照片</button>
      <small>单张限 16 MiB、2400 万像素，长边 8192 像素<br>合计限 64 MiB、9600 万像素<br>对比图按左图画幅导出，长边最多 2048 像素</small>
    </section>
    <section class="lb-ready" hidden>
      <div class="lb-choices">
        <label><b>左图</b><select aria-label="左图"></select></label>
        <button data-lb="swap" title="互换左右图" aria-label="互换左右图">${icon('ChevronsUpDown')}</button>
        <label><b>右图</b><select aria-label="右图"></select></label>
      </div>
      <div class="lb-stage">
        <figure>
          <div class="lb-layers"></div>
          <span aria-hidden="true"><i>${icon('ChevronsUpDown', 23)}</i></span>
          <input type="range" min="0" max="1000" value="500" aria-label="左图显示比例">
        </figure>
      </div>
      <div class="lb-tools">
        <button data-lb="play" aria-pressed="false">${icon('Play', 16)}自动显影</button>
        <output aria-live="off"></output>
        <button data-lb="save" class="lb-strong">${icon('Download', 16)}下载 PNG</button>
      </div>
    </section>
    <p class="lb-status" role="status" hidden></p>
    <footer>仅在本机对比，关闭后清除导入的照片</footer>`
}

export function openLightbox(host) {
  const dialog = document.createElement('dialog')
  dialog.className = 'fh-lightbox'
  dialog.setAttribute('aria-label', '对比照片')
  dialog.innerHTML = markup()
  const find = s => dialog.querySelector(s)
  const action = name => find('[data-lb="' + name + '"]')
  const file = find('[type=file]'), range = find('[type=range]')
  const [left, right] = dialog.querySelectorAll('select')
  const frame = find('figure'), layers = find('.lb-layers')
  const status = find('.lb-status'), play = action('play')
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let photos = [], pair = [0, 1], busy = false, closed = false, animation = 0
  const urls = new Set()

  function message(text = '', error = false) {
    status.textContent = text
    status.hidden = !text
    status.classList.toggle('lb-error', error)
  }
  function lock(value) {
    busy = value
    dialog.setAttribute('aria-busy', String(value))
    for (const control of dialog.querySelectorAll('button, input, select')) {
      if (control !== action('close')) control.disabled = value
    }
  }
  function split(value) {
    range.value = String(value)
    const percent = +range.value / 10
    frame.style.setProperty('--lb-cut', percent + '%')
    find('output').textContent = '左 ' + Math.round(percent) + '%'
    range.setAttribute('aria-valuetext', percent + '%')
  }
  function pause() {
    if (!animation) return
    cancelAnimationFrame(animation)
    animation = 0
    play.setAttribute('aria-pressed', 'false')
    play.innerHTML = icon('Play', 16) + '自动显影'
  }
  play.onclick = () => {
    if (animation) return pause()
    let direction = +range.value > 500 ? -1 : 1, last = performance.now()
    play.setAttribute('aria-pressed', 'true')
    play.innerHTML = '<span class="lb-pause" aria-hidden="true"></span>暂停显影'
    function advance(now) {
      const elapsed = now - last
      if (!motion.matches || elapsed >= 950) {
        const next = +range.value + direction * (motion.matches ? 200 : Math.min(elapsed, 60) / 5)
        split(Math.min(1000, Math.max(0, next)))
        if (next >= 1000 || next <= 0) direction *= -1
        last = now
      }
      animation = requestAnimationFrame(advance)
    }
    animation = requestAnimationFrame(advance)
  }
  range.onpointerdown = pause
  range.oninput = () => { pause(); split(range.value) }
  function present(set, a, b) {
    pause()
    const first = set[a].image, second = set[b].image
    const { width, height } = first
    const canvases = [first, second].map(photo => layer(photo, width, height))
    layers.replaceChildren(...canvases)
    dialog.style.setProperty('--lb-ratio', String(width / height))
    pair = [a, b]
    left.value = String(a)
    right.value = String(b)
    const different = Math.abs(width / height * second.height / second.width - 1) > .005
    message((different ? '画幅不同，右图居中留边' : '拖动分隔线或按方向键') + ' · PNG ' + width + ' × ' + height)
  }
  function select(a, b) {
    try { present(photos, a, b) }
    catch (error) {
      left.value = String(pair[0])
      right.value = String(pair[1])
      message('换图失败，请重新选择。' + error.message, true)
    }
  }
  left.onchange = () => select(+left.value, left.value === right.value ? pair[0] : pair[1])
  right.onchange = () => select(left.value === right.value ? pair[1] : pair[0], +right.value)
  action('swap').onclick = () => select(pair[1], pair[0])
  action('open').onclick = action('replace').onclick = () => { pause(); file.click() }

  file.onchange = async () => {
    const files = Array.from(file.files)
    file.value = ''
    if (!files.length || busy || closed) return
    pause()
    lock(true)
    const pending = [], pixels = []
    let index = 0
    try {
      if (files.length < 2 || files.length > 8) throw Error('请一次选择 2–8 张照片')
      if (files.some(f => f.size > 16 * MiB)) throw Error('每张照片请控制在 16 MiB 以内')
      if (files.reduce((sum, f) => sum + f.size, 0) > 64 * MiB) throw Error('这组照片合计超过 64 MiB，请减少张数')
      let total = 0
      for (const f of files) {
        index++
        message('正在检查第 ' + index + ' 张照片…')
        const [w, h] = dimensions(await f.arrayBuffer())
        if (closed) return
        if (!w || !h) throw Error(invalid)
        if (w > 8192 || h > 8192 || w * h > 24000000) throw Error(tooLarge)
        pixels.push(w * h)
        total += w * h
        if (total > 96000000) throw Error('这组照片合计超过 9600 万像素，请减少张数')
      }
      for (index = 1; index <= files.length; index++) {
        message('正在读取 ' + index + ' / ' + files.length + '…')
        const photo = files[index - 1]
        pending.push({ name: photo.name, image: await decode(photo, pixels[index - 1]) })
        if (closed) return
      }
      index = 0
      present(pending, 0, 1)
      release(photos)
      photos = pending
      for (const [i, control] of [left, right].entries()) {
        control.replaceChildren(...photos.map(({ name }, k) => new Option((k + 1) + ' · ' + name, String(k))))
        control.selectedIndex = i
      }
      find('.lb-empty').hidden = true
      find('.lb-ready').hidden = action('replace').hidden = false
      split(500)
    } catch (error) {
      if (!closed) message((index ? '第 ' + index + ' 张 · ' : '') + (error.name === 'Error' ? error.message : '无法读取照片，请重选文件'), true)
    } finally {
      if (pending !== photos) release(pending)
      if (!closed) {
        lock(false)
        if (pending === photos) range.focus({ preventScroll: true })
      }
    }
  }

  function revoke(url) {
    if (urls.delete(url)) URL.revokeObjectURL(url)
  }
  action('save').onclick = async () => {
    pause()
    lock(true)
    message('正在生成对比图…')
    const [a, b] = layers.children
    const canvas = document.createElement('canvas')
    try {
      const { width, height } = a
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('浏览器无法绘图')
      const x = Math.round(width * +range.value / 1000)
      ctx.drawImage(b, 0, 0)
      if (x) ctx.drawImage(a, 0, 0, x, height, 0, 0, x, height)
      if (x && x < width) {
        ctx.fillStyle = 'white'
        ctx.fillRect(x, 0, Math.max(1, Math.round(width / 960)), height)
      }
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
      if (closed) return
      if (!blob) throw Error('PNG 生成失败')
      const link = document.createElement('a')
      const url = URL.createObjectURL(blob)
      urls.add(url)
      setTimeout(() => revoke(url), 30000)
      link.href = url
      link.download = '未来家-照片对比-' + Date.now() + '.png'
      link.click()
      message('已生成对比图 · PNG ' + width + ' × ' + height)
    } catch (error) {
      if (!closed) message('保存失败，请重试。' + error.message, true)
    } finally {
      canvas.width = canvas.height = 0
      if (!closed) lock(false)
    }
  }

  function destroy() {
    if (closed) return
    closed = true
    pause()
    document.removeEventListener('visibilitychange', pause)
    release(photos)
    for (const url of urls) revoke(url)
    file.value = ''
    for (const canvas of layers.children) canvas.width = canvas.height = 0
    left.replaceChildren()
    right.replaceChildren()
    if (dialog.open) dialog.close()
    dialog.remove()
  }
  dialog.onkeydown = e => e.stopPropagation()
  dialog.onclose = action('close').onclick = destroy
  dialog.oncancel = e => { e.preventDefault(); destroy() }
  host.append(dialog)
  try {
    dialog.showModal()
    document.addEventListener('visibilitychange', pause)
    return destroy
  } catch (error) {
    destroy()
    throw error
  }
}
