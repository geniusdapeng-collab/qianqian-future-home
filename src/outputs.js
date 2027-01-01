import {icon} from './icons.js'
import {
  totals, cents, pointNumbers, pointCode, pointRows, pointHeading, csvText, quoteDocument, quoteHeading,
  planNote, quoteNote, floorsOf, levelOf, roomLabel, mountName, mountHeight, planSlice
} from './pricing.js'
import './outputs.css'

const categories = [
  ['照明', '#aa671f', ['light', 'night', 'strip', 'spot', 'pendant']],
  ['环境', '#27786c', ['ac', 'air', 'curtain']],
  ['影音', '#5c5ead', ['speaker', 'tv']],
  ['安防', '#b14c47', ['lock', 'camera', 'leak', 'sensor', 'smoke']],
  ['控制', '#346899', ['panel', 'hub']]
]
const category = kind => categories.find(item => item[2].includes(kind)) || categories.at(-1)
const clean = s => String(s ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
const esc = s => clean(s).replace(/[<>&"']/g, c => ({'<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&#39;'})[c])
const money = n => n == null ? '待核价' : '¥' + (n / 100).toLocaleString('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2})
const clip = (s, n) => s.length <= n ? s : s.slice(0, n - 1) + '…'
const button = (action, label, image, style = '', attr = '') =>
  `<button type="button" data-do="${action}" class="${style}" ${attr}>${image ? icon(image) : ''}${esc(label)}</button>`
const select = (name, label, current, values) =>
  `<select aria-label="${esc(label)}" data-pick="${name}">${values.map(([value, text]) =>
    `<option value="${esc(value)}" ${value === current ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`
const deviceIcon = (kind,catalog) => `<span class="out-icon" style="color:${category(kind)[1]}">${icon(catalog[kind].icon)}</span>`
const localDay = () => {
  const date = new Date()
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}

function download(data, type, filename) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([data], { type }))
  try {
    link.href = url
    link.download = filename.replace(/[\\/:*?"<>|]/g, '_')
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}

function table(heading, rows) {
  return `<table>${heading ? `<thead><tr>${heading.map(s => `<th>${esc(s)}</th>`).join('')}</tr></thead>` : ''}
    <tbody>${rows.map(row => `<tr>${row.map(s => `<td>${esc(s)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
}

function printPage(name, body) {
  const sheet = window.open('', '_blank')
  if (!sheet) throw new Error('打印窗口被拦截，请允许此页面弹出窗口')
  sheet.opener = null
  const doc = sheet.document
  doc.title = name
  doc.documentElement.lang = 'zh-CN'
  const style = doc.createElement('style')
  style.textContent = `@page{size:A4;margin:13mm;
      @bottom-left{content:"千千智能家   /   方案沟通稿";font:10px system-ui;color:#546551}
      @bottom-right{content:counter(page) " / " counter(pages);font:10px system-ui;color:#546551}}
    body{font:12px/1.55 system-ui,sans-serif;color:#232621;max-width:900px;margin:24px auto}
    h1{font-size:22px;border-bottom:2px solid #364a39;padding-bottom:10px;overflow-wrap:anywhere}
    h2{font-size:15px;color:#364a39;break-after:avoid}section+section{break-before:page}
    table{width:100%;border-collapse:collapse;margin:12px 0;font-variant-numeric:tabular-nums}
    td,th{padding:5px 5px;border-bottom:1px solid #d4d6d0;text-align:left;font-size:11px;overflow-wrap:anywhere}
    th{background:#eef1eb;white-space:nowrap}td:empty::before{content:"—";color:#90958e}
    table+table :is(td,th):nth-child(n+5){white-space:nowrap;text-align:right}
    table+table :is(td,th):first-child{min-width:70px}
    table+table :is(td,th):nth-child(3){min-width:45px}
    table+table :is(td,th):last-child{padding-left:10px}
    table+table :is(td,th):nth-child(4){width:32%}
    table+table td:nth-child(4){color:#4e594a;font-size:10px}
    table+table td{padding-block:7px}
    h1+table:has(thead) th:first-child{min-width:78px}
    h1+table:has(thead) th:nth-child(3){min-width:52px}
    p+table :is(td,th):nth-child(n+8){text-align:right;white-space:nowrap}
    tr,.terms{break-inside:avoid}th{color:#364a39}svg{width:100%;max-height:150mm}
    .costs{max-width:55%;margin-left:auto}.costs td:last-child{text-align:right}
    .costs tr:last-child td{font-weight:bold;font-size:14px;color:#364a39;border-bottom:2px solid}
    @media print{body{margin:0}button{display:none}}`
  doc.head.append(style)
  doc.body.innerHTML = `<button type="button">打印 / 保存 PDF</button><h1>${esc(name)}</h1>${body}`
  doc.querySelector('button').onclick = () => sheet.print()
  sheet.focus()
  sheet.print()
}

// Use a single drawing coordinate system for screen, SVG, print and pointer conversion.
function projection(rooms) {
  const minX = Math.min(...rooms.map(r => r.x - r.w / 2))
  const minZ = Math.min(...rooms.map(r => r.z - r.d / 2))
  const w = Math.max(...rooms.map(r => r.x + r.w / 2)) - minX
  const h = Math.max(...rooms.map(r => r.z + r.d / 2)) - minZ
  const scale = Math.min(828 / w, 604 / h)
  const width = Math.round(scale * w + 116)
  const height = Math.round(scale * h + 116)
  const boxes = new Map(rooms.map(r => [r.id, {
    x: 58 + (r.x - r.w / 2 - minX) * scale, y: 58 + (r.z - r.d / 2 - minZ) * scale,
    width: r.w * scale, height: r.d * scale
  }]))
  return { width, height, boxes, w, h }
}

function drawPlan(project, selected = '', exporting = false) {
  if (!project.rooms.length) return '<p class="out-empty">本层暂无房间</p>'
  const { width, height, boxes, w, h } = projection(project.rooms)
  const mobile = !exporting && window.matchMedia('(max-width:760px)').matches
  const badgeScale = mobile && project.devices.length < 64 ? 1.55 : 1
  const ids = pointNumbers(project.devices)
  const markers = project.devices.filter(d => boxes.has(d.roomId)).map(d => {
    const b = boxes.get(d.roomId)
    return { d, x: b.x + d.u * b.width, y: b.y + d.v * b.height, number: ids.get(d.id) }
  })
  const roomRects = []
  const names = []
  const occupied = []
  for (const r of project.rooms) {
    const b = boxes.get(r.id)
    roomRects.push(`<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="${r.type === 'bath' || r.type === 'kitchen' ? '#f0f5f4' : '#faf9f5'}" stroke="#4c534b" stroke-width="5"/>`)
    const fs = Math.max(9, Math.min(17 * badgeScale, b.width / 4, b.height / 3))
    const name = clip(r.name, Math.max(2, Math.floor((b.width - 12) / fs)))
    const labelWidth = fs * name.length
    const choices = [.5, .32, .68, .19, .81].flatMap(v => [.5, .35, .65].map(u => ({
      x: b.x + u * b.width, y: b.y + v * b.height
    })))
    const spot = choices.find(p => p.x - labelWidth / 2 >= b.x + 3 && p.x + labelWidth / 2 < b.x + b.width - 3 &&
      markers.every(m => Math.abs(m.y - p.y) > 26 * badgeScale || Math.abs(m.x - p.x) > labelWidth / 2 + 19 * badgeScale)) || choices[0]
    occupied.push({ ...spot, dx: labelWidth / 2, dy: fs / 2 })
    names.push(`<text x="${spot.x}" y="${spot.y}" fill="#636c61" dominant-baseline="central" font-size="${fs}">${esc(name)}</text>`)
  }
  // Displace only a number badge when positions coincide. Leaders end at the actual point.
  const pins = markers.map(({ d, x, y, number }) => {
    let dx = 0, dy = 0
    for (let i = 0; i <= 150; i++) {
      const radius = i ? 19 + Math.floor((i - 1) / 12) * 14 : 0
      const a = i * Math.PI / 6
      dx = Math.cos(a) * radius
      dy = Math.sin(a) * radius
      if (x + dx < 28 || x + dx > width - 22 || y + dy < 28 || y + dy > height - 22) continue
      if (occupied.every(p => p.dx == null ? Math.hypot(x + dx - p.x, y + dy - p.y) > 29 * badgeScale :
        Math.abs(x + dx - p.x) > p.dx + 16 * badgeScale || Math.abs(y + dy - p.y) > p.dy + 16 * badgeScale)) break
      dx = dy = 0
    }
    occupied.push({ x: x + dx, y: y + dy })
    const color = category(d.kind)[1]
    const attrs = exporting ? '' : `data-pin="${esc(d.id)}" role="button" tabindex="0" aria-label="选择点位 ${pointCode(number)}"`
    return `<g transform="translate(${x} ${y})" ${attrs}>
      ${dx || dy ? `<path d="M0 0L${dx} ${dy}" stroke="${color}" stroke-width="1.5"/><circle r="3" fill="${color}"/>` : ''}
      <g transform="translate(${dx} ${dy}) scale(${badgeScale})">${selected === d.id ? '<circle r="19" fill="#d6ed97" stroke="#364a39" stroke-width="1.5"/>' : ''}
      <circle r="14" fill="${color}" stroke="white" stroke-width="2"/>
      <text dominant-baseline="central" font-size="${number > 99 ? 10 : 13}" fill="white" font-weight="600">${String(number).padStart(2,'0')}</text></g>
    </g>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" class="out-map" viewBox="0 0 ${width} ${height}" font-family="system-ui,sans-serif" text-anchor="middle" aria-label="安装点位平面图">
    <path stroke="#838c81" d="M58 21H${width-58}M58 14v19M${width-58} 14v19 M21 58V${height-58}M14 58h19M14 ${height-58}h19" />
    <g font-size="15" fill="#51584e" stroke="#fff" stroke-width="9" paint-order="stroke">
      <text x="${width/2}" y="26">${w.toFixed(2)} m</text>
      <text transform="translate(26 ${height/2}) rotate(-90)">${h.toFixed(2)} m</text></g>
    ${roomRects.join('')}${names.join('')}${pins.join('')}
  </svg>`
}

const layers = {all:'全部', ceiling:'天花', other:'墙面与地面'}
const floorTitle = (floor,layer,count) => floor.name + ' · 层高 ' + floor.height + ' m · ' + layers[layer] + ' · ' + count + ' 个点位'

function vectorDocument(project, sheet, slices, layer) {
  const at = [34, 120, 335, 535, 660, 770, 880]
  const words = (row, y) => row.map((s, i) =>
    `<text x="${at[i]}" y="${y}">${esc(clip(String(s), i === 1 ? 13 : 12))}</text>`).join('')
  let height = 90
  const groups = slices.map(({floor,view}) => {
    const rows = pointRows(view, sheet)
    const top = height
    height += 770 + 25 * rows.length
    return `<g transform="translate(0 ${top})">
      <text x="32" y="20" font-weight="bold" font-size="17">${esc(floorTitle(floor,layer,rows.length))}</text>
      ${drawPlan(view,'',true).replace('<svg ', '<svg x="30" y="36" width="940" height="620" ')}
      <path d="M32 665H968" stroke="#364a39"/>
      ${words([pointHeading[0],pointHeading[2],pointHeading[3],...pointHeading.slice(6)], 693)}
      ${rows.map((row,i)=>words([row[0],row[2],row[3],...row.slice(6)], 727+i*25)).join('')}
    </g>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="${height}" viewBox="0 0 1000 ${height}" font-family="system-ui,sans-serif" fill="#253128" font-size="15">
    <rect width="100%" height="100%" fill="white"/>
    <text x="32" y="38" font-weight="bold" font-size="22">${esc(clip(project.title, 30))} · 安装点位图</text>
    <text x="32" y="66">${esc(planNote)}</text>
    ${groups.join('')}
  </svg>`
}

const field = (key, label, value, options = {}) => {
  const { kind, type='text', hint='', max=40 } = options
  const invalid = type === 'money' && String(value ?? '').trim() && cents(value) == null
  return `<label>${esc(label)}<input data-key="${key}" ${kind ? `data-kind="${esc(kind)}"` : ''}
    type="${type==='money' ? 'text' : type}" ${type==='money' ? 'inputmode="decimal"' : ''}
    aria-invalid="${!!invalid}" placeholder="${esc(hint)}" value="${esc(value)}" maxlength="${max}"></label>`
}
const amountField = (key,label,value,kind) => field(key,label,value,{kind,type:'money',hint:kind ? '待核价' : '0.00',max:12})
const roomOptions = project => project.rooms.map(r => [r.id, roomLabel(project,r)])
const kindOptions = (catalog,layer) => Object.entries(catalog)
  .filter(([,c])=>layer==='all' || (layer==='ceiling')===(c.mount==='ceiling'))
  .map(([k,c]) => [k,c.name])
const empty = `<p class="out-empty">还没有设备，请先添加安装点位。</p>`

function planView(project, catalog, state) {
  const view = planSlice(project,catalog,state.floor,state.layer)
  const floor = floorsOf(project).find(f=>f.id===state.floor)
  const ids = pointNumbers(view.devices)
  const point = view.devices.find(d => d.id === state.id)
  const room = view.rooms.find(r => r.id === point?.roomId)
  const mount = catalog[point?.kind]?.mount
  const metric = (name, label, value, max, auto=false) => `<label>${label}<input type="number" data-dim="${name}" min="0" max="${max}" step="any" value="${+value.toFixed(3)}" ${auto?'readonly':''}></label>`
  return `<div class="out-head out-toolbar">
    <div class="out-actions">
      ${select('floor','选择楼层',state.floor,floorsOf(project).map(f=>[f.id,f.name]))}
      <span>层高 ${floor.height} m　·　${view.devices.length} 个点位</span>
    </div>
    <div class="out-layers" aria-label="安装面筛选">${Object.entries(layers).map(([k,label])=>
      button('layer',label,'','',`data-layer="${k}" aria-pressed="${state.layer===k}"`)).join('')}</div>
  </div>
  <div class="out-columns"><div class="out-drawing out-card">
    <div class="out-head">
      <div class="out-legend">${categories.map(([label, color]) => `<span><b style="background:${color}"></b>${label}</span>`).join('')}</div>
      <div class="out-actions">
        ${button('zoom-out','','Minus','out-square','aria-label="缩小"'+(state.zoom<=1 ? ' disabled' : ''))}
        <span>${Math.round(state.zoom*100)}%</span>
        ${button('zoom-in','','Plus','out-square','aria-label="放大"'+(state.zoom>=3 ? ' disabled' : ''))}
      </div>
    </div>
    <div class="out-scroll"><div class="out-paper" style="width:${state.zoom*100}%;height:${state.zoom*100}%">${drawPlan(view, state.id)}</div></div>
    <p>拖动编号可调整位置，指引线末端表示实际安装点。导出与打印包含所有楼层的当前安装面。</p>
  </div><div class="out-stack">
    <div class="out-card">
      <h3>${icon('MapPin')} 点位详情</h3>
      ${point && room ? `
      ${select('pin','选择点位',point.id,view.devices.map(d => [d.id, pointCode(ids.get(d.id)) + '　' +
        view.rooms.find(r => r.id === d.roomId)?.name + ' · ' + catalog[d.kind]?.name]))}
      <p>${esc(room.name)}　${room.w.toFixed(2)} × ${room.d.toFixed(2)} m　·　${mountName(mount)}安装</p>
      <div class="out-fields">
        ${metric('u','距左墙 (m)', point.u * room.w, room.w)}
        ${metric('v','距上墙 (m)', point.v * room.d, room.d)}
        ${metric('height',mount==='ceiling'?'跟随层高 (m)':'离地高度 (m)', mountHeight(floor,mount,point.height),floor.height,mount==='ceiling')}
        <div class="out-delete">${button('remove','移除','Trash2','out-soft')}</div>
      </div>` : empty}
    </div>
    <div class="out-card"><h3>${icon('Plus')} 新增设备</h3>
      <div class="out-fields">
        <label>安装房间${select('room','安装房间',state.room,view.rooms.map(r=>[r.id,r.name]))}</label>
        <label>设备类型${select('kind','设备类型',state.kind,kindOptions(catalog,state.layer))}</label>
      </div>
      ${button('add','添加点位','Plus','out-primary out-wide',view.rooms.length && state.kind ? '' : 'disabled')}
    </div>
    <p class="out-hint">${planNote}</p>
  </div></div>`
}

function listView(project, sheet, state, catalog) {
  const ids = pointNumbers(project.devices)
  const rooms = project.rooms.filter(r => !state.filter || r.id === state.filter)
  const roomList = rooms.map(room => {
    const items = project.devices.filter(d => d.roomId === room.id)
    return `<div class="out-card out-room">
      <div class="out-head"><h3>${esc(roomLabel(project,room))}</h3><span>${items.length} 件</span></div>
      ${items.length ? items.map(d => {
        const line = sheet.lines.find(l => l.kind === d.kind)
        if (!line) return '<p>未知设备，请核对项目数据</p>'
        return `<div class="out-item">
          ${deviceIcon(d.kind,catalog)}
          <div><b>${esc(line.name)}</b><small>${esc([mountName(line.mount),line.brand,line.model].filter(Boolean).join(' · '))}</small></div>
          <button type="button" data-do="locate" data-id="${esc(d.id)}" title="查看安装点位">${icon('MapPin')} ${pointCode(ids.get(d.id))}</button>
        </div>`
      }).join('') : '<p>此房间暂无设备</p>'}
    </div>`
  }).join('')
  const lines = sheet.lines.map(l => {
    const qty = state.filter ? l.inRooms.get(state.filter) || 0 : l.count
    return qty ? `<div class="out-item">${deviceIcon(l.kind,catalog)}<span>${esc(l.name)}</span><b>× ${qty}</b></div>` : ''
  }).join('')
  return `<div class="out-columns"><div>
    <div class="out-head out-tools">
      ${select('filter','按房间筛选',state.filter,[['','全屋空间'],...roomOptions(project)])}
      <span>导出包含全屋设备</span>
    </div>
    <div class="out-rooms">${roomList}</div>
  </div><div class="out-card out-summary">
    <h3>${icon('List')} ${state.filter ? '本房间' : '全屋'}设备汇总</h3>
    ${lines || empty}
    ${button('plan','增减设备与点位','MapPin','out-wide')}
    ${button('quote','核对项目报价','ReceiptText','out-primary out-wide')}
  </div></div>`
}

function totalSummary(sheet) {
  const over = sheet.balance < 0
  const diff = sheet.balance == null ? '' : !sheet.balance ? '与预算持平' :
    (over ? '超出预算 ' : '预算结余 ') + money(Math.abs(sheet.balance))
  return `<span>${sheet.pending ? '已计价部分小计' : '项目合计'} · 人民币</span>
    <strong>${sheet.errors.length ? '请修正录入' : money(sheet.totalCents)}</strong>
    <span>${esc(sheet.status)}</span>
    <div class="out-breakdown">
      <div>设备小计<b>${money(sheet.hardware)}</b></div>
      <div>安装调试与辅材<b>${money(sheet.service + sheet.parts)}</b></div>
      <div>整单优惠<b>− ${money(sheet.discount)}</b></div>
    </div>
    ${sheet.budget ? `<div class="out-budget">预算 ${money(sheet.budget)}<br>${esc(diff)}</div>` : ''}
    ${sheet.errors.length ? `<div role="alert">${esc(sheet.errors[0])}</div>` : ''}`
}

function sourceTag(l) {
  return l.unit == null ? '待核价' : l.example ? '示例价' : '门店价'
}

function quoteView(project, sheet, catalog) {
  const q = project.pricing || {}
  return `<div class="out-columns">
    <div class="out-card out-price">
      <div class="out-head"><h3>设备明细</h3>${button('list','查看清单','List')}</div>
      <p>每个实物按一个点位计价。单价留空标记为待核价，不计入合计。</p>
      ${sheet.lines.map((l,i) => `<section class="out-line">
        <div class="out-head">
          <div class="out-description">${deviceIcon(l.kind,catalog)}<b>${esc(l.name)} × ${l.count}</b>
            <small data-source="${i}">${sourceTag(l)}</small></div>
          <b data-subtotal="${i}">${money(l.subtotal)}</b>
        </div>
        <p>${esc(l.allocation)}</p>
        <div class="out-fields">
          ${field('brand','品牌',l.brand,{kind:l.kind,hint:'待选品牌'})}
          ${field('model','型号',l.model,{kind:l.kind,hint:'待选型号'})}
          ${amountField('price','单价 (元)',l.raw,l.kind)}
        </div></section>`).join('') || empty}
    </div>
    <div class="out-stack">
      <div class="out-card out-total" aria-live="polite">${totalSummary(sheet)}</div>
      <div class="out-card">
        <h3>服务与优惠</h3>
        <div class="out-fields">
          ${amountField('service','安装调试 (元)',q.service)}
          ${amountField('parts','辅材费用 (元)',q.parts)}
          ${amountField('discount','整单优惠 (元)',q.discount)}
          <label>客户预算 (元)<input data-budget type="text" inputmode="decimal" maxlength="11" value="${esc(project.budget || '')}" placeholder="未设预算"></label>
        </div>
      </div>
      <div class="out-card">
        <h3>客户单据</h3>
        <div class="out-stack">
          ${field('store','门店名称',q.store,{hint:'待填写'})}
          ${field('expires','有效至',q.expires,{type:'date'})}
          <label>交付范围<textarea rows="3" data-key="scope" maxlength="240" placeholder="限清单内的设备和列明服务，未列明的土建、水电和拆改另议。">${esc(q.scope)}</textarea></label>
        </div>
        <p>${quoteNote}</p>
      </div>
    </div>
  </div>`
}

const selectedPins = new WeakMap()
const titles = {plan:'安装点位图', list:'设备清单', quote:'项目报价单'}

function exportsFor(action, page, project, sheet, catalog, layer) {
  const name = project.title + ' · ' + titles[page] + (page==='plan' && layer!=='all' ? ' · '+layers[layer] : '')
  const csv = rows => download(csvText(rows), 'text/csv;charset=utf-8', name+'.csv')
  if (page === 'plan') {
    const slices = floorsOf(project).map(floor=>({floor,view:planSlice(project,catalog,floor.id,layer)}))
      .filter(({view})=>view.rooms.length)
    if (action === 'svg') return download(vectorDocument(project,sheet,slices,layer), 'image/svg+xml;charset=utf-8',name+'.svg')
    if (action === 'csv') return csv([[name],[planNote],pointHeading,...slices.flatMap(({view})=>pointRows(view,sheet))])
    return printPage(name, slices.map(({floor,view})=>
      `<section><h2>${esc(floorTitle(floor,layer,view.devices.length))}</h2>
        ${drawPlan(view,'',true)}<p>${esc(planNote)}</p>
        ${view.devices.length ? table(pointHeading,pointRows(view,sheet)) : '<p>本层没有符合筛选条件的点位。</p>'}</section>`).join(''))
  }
  if (!sheet.count) throw new Error('请先添加设备')
  if (page === 'quote') {
    const doc = quoteDocument(project, sheet, localDay())
    if (action === 'csv') return csv([[name], ...doc.info, [], quoteHeading, ...doc.lines, [], ...doc.costs, [], ...doc.notes.map(n => [n])])
    printPage(name, table(null, doc.info) + table(quoteHeading, doc.lines) +
      `<div class="terms"><div class="costs">${table(null,doc.costs)}</div>
        ${doc.notes.map(s => `<p>${esc(s)}</p>`).join('')}<p>客户意见　____________________________________　日期　________________</p></div>`)
  } else {
    const rows = pointRows(project,sheet)
    const count = ['设备汇总','品牌','型号','数量','分布']
    const lines = sheet.lines.map(l => [l.name,l.brand,l.model,l.count,l.allocation])
    if (action === 'csv') return csv([[name],[planNote],pointHeading,...rows,[],count,...lines])
    printPage(name, table(count,lines) +
      `<p>${esc(planNote)}</p>` + table(pointHeading,rows))
  }
}

function preserveNumbers(devices) {
  const numbers = pointNumbers(devices)
  for (const d of devices) d.pointNo = numbers.get(d.id)
}

function makePoint(project, spec, room, kind) {
  const existing = project.devices.filter(d => d.roomId === room.id)
  if (existing.length >= 24 || project.devices.length >= 200) throw new Error('全屋最多 200 个点位，每间最多 24 个')
  const same = existing.find(d => d.kind === kind)
  const u = same?.u ?? spec.u, v = same?.v ?? spec.v
  const choices = [[u,v]]
  for (let i=0; i<25; i++) choices.push([i%5*.2+.1, Math.floor(i/5)*.2+.1])
  const distance = (p,d) => Math.hypot((p[0]-d.u)*room.w, (p[1]-d.v)*room.d)
  const score = p => Math.min(.58,...existing.map(d => distance(p,d))) - .06*distance(p,{u,v})
  const [px,py] = choices.sort((a,b) => score(b)-score(a))[0]
  let id
  do { id = 'm' + Math.random().toString(36).slice(2,12) } while (project.devices.some(d => d.id === id))
  return {id,roomId:room.id,kind,u:px,v:py,
    height:mountHeight(levelOf(project,room),spec.mount,spec.height),value:spec.value,manual:true}
}

export function showOutput(container, page, project, { catalog, changed, go, toast, floor }) {
  const root = document.createElement('div')
  root.className = 'outputs'
  container.replaceChildren(root)
  if (!project.rooms.length) {
    root.innerHTML = '<p class="out-empty">请先在客户资料中创建房间。</p>'
    return
  }
  const getDevice = id => project.devices.find(d => d.id === id)
  const getRoom = id => project.rooms.find(r => r.id === id)
  const initial = getDevice(selectedPins.get(project))
  selectedPins.delete(project)
  const start = initial ? levelOf(project,getRoom(initial.roomId)) : floorsOf(project).find(f=>f.id===floor) || floorsOf(project)[0]
  const state = { id:initial?.id, room:initial?.roomId, kind:Object.keys(catalog)[0], filter:'', zoom:1, floor:start.id, layer:'all' }
  const slice = () => planSlice(project,catalog,state.floor,state.layer)
  function syncView() {
    const view = slice()
    const kinds = kindOptions(catalog,state.layer)
    const point = view.devices.find(d=>d.id===state.id) || view.devices.find(d=>d.roomId===state.room) || view.devices[0]
    state.id = point?.id
    state.room = point?.roomId || view.rooms[0]?.id
    if (!kinds.some(([k])=>k===state.kind)) state.kind=kinds[0]?.[0]
    state.zoom=1
  }
  syncView()
  const find = selector => root.querySelector(selector)
  const notify = message => {
    changed()
    if (message) toast(message)
  }
  let undo = null
  function render() {
    const sheet = totals(project, catalog)
    const sx = find('.out-scroll')?.scrollLeft || 0
    const sy = find('.out-scroll')?.scrollTop || 0
    root.innerHTML = `<div class="out-wrap">
      <div class="out-head out-title">
        <div><h2>${titles[page]}</h2>
          <p>${esc(project.title)}　·　${floorsOf(project).length} 层　·　${project.rooms.length} 个空间　·　${sheet.count} 件设备</p>
        </div>
        <div class="out-actions">
          ${undo ? button('undo','撤销移除','RotateCcw') : ''}
          ${page==='plan' ? button('svg','导出 SVG','Download') : ''}
          ${button('csv','导出 CSV','Download')}
          ${button('print','打印 / PDF','Printer','out-primary')}
        </div>
      </div>
      ${page==='plan' ? planView(project,catalog,state) : page==='list' ? listView(project,sheet,state,catalog) : quoteView(project,sheet,catalog)}
    </div>`
    if (find('.out-scroll')) find('.out-scroll').scrollTo(sx,sy)
  }

  function pick(id) {
    const d = getDevice(id)
    if (!d) return
    state.id=id
    state.room=d.roomId
    state.floor=levelOf(project,getRoom(d.roomId)).id
    if (!slice().devices.some(item=>item.id===id)) state.layer='all'
    render()
  }

  function add() {
    const d = makePoint(project,catalog[state.kind],getRoom(state.room),state.kind)
    project.devices.push(d)
    preserveNumbers(project.devices)
    project.exclusions = (project.exclusions || []).filter(key => key !== d.roomId + ':' + d.kind)
    undo = null
    project.scene = ''
    pick(d.id)
    notify('已添加设备，清单和报价已更新')
  }

  function remove() {
    const d = getDevice(state.id)
    if (!d) return
    const linked = project.custom?.filter(s => s.actions.some(a => a.id === d.id)) || []
    if (linked.length && !window.confirm('移除此设备将一并删除关联动作，空场景会被移除。继续移除？')) return
    preserveNumbers(project.devices)
    undo = { d, index:project.devices.indexOf(d), exclusions:project.exclusions, custom:project.custom, scene:project.scene, overrides:project.overrides }
    project.devices.splice(undo.index,1)
    if (project.overrides) project.overrides = project.overrides.filter(a=>a.id!==d.id)
    project.exclusions = [...new Set([...(project.exclusions || []), d.roomId + ':' + d.kind])]
    if (linked.length) project.custom = project.custom.map(s => ({
      ...s, actions:s.actions.filter(a => a.id !== d.id)
    })).filter(s => s.actions.length)
    project.scene = ''
    syncView()
    render()
    notify('已移除设备，可在本页撤销')
  }

  root.addEventListener('click', event => {
    const control = event.target.closest('button[data-do]')
    if (!control || control.disabled) return
    const action = control.dataset.do
    try {
      if (Object.hasOwn(titles,action)) return go(action)
      if (action==='locate') {
        selectedPins.set(project,control.dataset.id)
        return go('plan')
      }
      if (action==='add') return add()
      if (action==='remove') return remove()
      if (action==='layer') {
        state.layer = control.dataset.layer
        syncView()
        return render()
      }
      if (action==='undo' && undo) {
        const {d,index,exclusions,custom,scene,overrides} = undo
        project.devices.splice(index,0,d)
        Object.assign(project,{exclusions,custom,scene,overrides})
        undo = null
        pick(d.id)
        notify('已恢复点位')
      }
      if (action==='zoom-in' || action==='zoom-out') {
        state.zoom = Math.max(1,Math.min(3,state.zoom+(action==='zoom-in' ? .5 : -.5)))
        render()
      }
      if (['print','csv','svg'].includes(action)) exportsFor(action,page,project,totals(project,catalog),catalog,state.layer)
    } catch (error) { toast(error.message || '操作未完成，请重试') }
  })

  root.addEventListener('change', ({target}) => {
    const {pick: key, dim} = target.dataset
    if (target.hasAttribute('data-budget')) {
      const amount = cents(target.value.trim() || '0')
      if (amount == null || amount > 99999999 * 100) {
        target.value = project.budget || ''
        toast('预算范围为 0 至 99,999,999 元，最多两位小数')
        return
      }
      project.budget = amount / 100
      find('.out-total').innerHTML = totalSummary(totals(project,catalog))
      notify()
    }
    if (key === 'pin') return pick(target.value)
    if (key === 'floor') {
      state.floor=target.value
      syncView()
      return render()
    }
    if (['filter','room','kind'].includes(key)) {
      state[key] = target.value
      if (key === 'filter') render()
    }
    if (dim) {
      const d = getDevice(state.id)
      if (!d || (dim==='height' && catalog[d.kind].mount==='ceiling')) return
      const value = target.valueAsNumber
      if (!Number.isFinite(value) || !target.validity.valid) {
        toast('请输入 0 至 ' + (+target.max).toFixed(3) + ' 米以内的数值')
        render()
        return
      }
      const r = getRoom(d.roomId)
      d[dim] = value / (dim==='u' ? r.w : dim==='v' ? r.d : 1)
      find('.out-paper').innerHTML = drawPlan(slice(),state.id)
      notify()
    }
  })

  root.addEventListener('input', ({target}) => {
    const { key, kind } = target.dataset
    if (!key) return
    const q = project.pricing ||= {}
    if (kind && Object.hasOwn(catalog,kind) && ['model','price','brand'].includes(key)) {
      q.items ||= {}
      q.items[kind] = {...q.items[kind], [key]:target.value}
    } else if (['scope','store','expires','discount','parts','service'].includes(key)) q[key] = target.value
    else return
    const sheet = totals(project,catalog)
    find('.out-total').innerHTML = totalSummary(sheet)
    if (target.inputMode==='decimal') target.setAttribute('aria-invalid',String(!!target.value.trim() && cents(target.value)==null))
    sheet.lines.forEach((line,i) => {
      find('[data-subtotal="'+i+'"]').textContent=money(line.subtotal)
      find('[data-source="'+i+'"]').textContent=sourceTag(line)
    })
    notify()
  })

  // Track pointer deltas rather than snapping an offset number badge onto its leader anchor.
  let drag = null
  root.addEventListener('pointerdown', event => {
    const pin = event.target.closest('[data-pin]')
    if (!pin || event.button !== 0 || drag) return
    const d = getDevice(pin.dataset.pin)
    const b = projection(slice().rooms).boxes.get(d.roomId)
    const matrix = pin.ownerSVGElement.getScreenCTM()
    if (!b || !matrix) return
    event.preventDefault()
    pin.setPointerCapture(event.pointerId)
    drag = { pin, d, b, pointer:event.pointerId, x:event.clientX, y:event.clientY, inverse:matrix.inverse() }
  })

  root.addEventListener('pointermove', event => {
    if (!drag || drag.pointer !== event.pointerId) return
    const {pin,d,b,inverse,x,y} = drag
    const delta = new DOMPoint(event.clientX-x,event.clientY-y,0,0).matrixTransform(inverse)
    const bound = n => Math.min(1,Math.max(0,n))
    drag.u = bound(d.u + delta.x/b.width)
    drag.v = bound(d.v + delta.y/b.height)
    pin.setAttribute('transform',`translate(${b.x+drag.u*b.width} ${b.y+drag.v*b.height})`)
  })
  const finish = event => {
    if (!drag || drag.pointer !== event.pointerId) return
    const {d,u,v} = drag
    drag=null
    if (event.type==='pointerup' && u!=null && (u!==d.u || v!==d.v)) {
      Object.assign(d,{u,v})
      notify()
    }
    pick(d.id)
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) root.addEventListener(type,finish)
  root.addEventListener('keydown', event => {
    const id = event.target.dataset.pin
    if (id && ['Enter',' '].includes(event.key)) {
      event.preventDefault()
      pick(id)
      find('[data-pick="pin"]')?.focus({preventScroll:true})
    }
  })
  render()
}
