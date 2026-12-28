// Amounts enter and leave the UI in yuan. All line and order math uses integer fen.
export function cents(raw) {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(String(raw ?? '').trim())
  return match ? Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0')) : null
}

export function pointNumbers(devices) {
  const numbers = new Map()
  const used = new Set()
  for (const d of devices) {
    if (Number.isInteger(d.pointNo) && d.pointNo > 0 && d.pointNo <= 9999 && !used.has(d.pointNo)) {
      numbers.set(d.id, d.pointNo)
      used.add(d.pointNo)
    }
  }
  let candidate = 1
  for (const d of devices) {
    if (numbers.has(d.id)) continue
    while (used.has(candidate)) candidate++
    numbers.set(d.id, candidate++)
  }
  return numbers
}

export const pointCode = n => 'P' + String(n).padStart(2, '0')
export const decimal = n => n == null ? '待核价' : (n / 100).toFixed(2)
export const floorsOf = p => p.floors?.length ? p.floors : [{id:'f1',name:'一层',height:2.8}]
export const levelOf = (p,r) => floorsOf(p).find(f=>f.id===r?.floor) || floorsOf(p)[0]
export const roomLabel = (p,r) => p.floors?.length ? levelOf(p,r).name + ' · ' + r.name : r.name
export const mountName = mount => ({ceiling:'天花',wall:'墙面',floor:'地面',table:'台面'})[mount] || '待核'
export const mountHeight = (floor, mount, value) => mount === 'ceiling' ? floor.height : Math.min(floor.height, value)

// Filter only the view. Quantities and point numbers belong to the entire project.
export function planSlice(project, catalog, floorId, layer = 'all') {
  const rooms = project.rooms.filter(r=>levelOf(project,r).id===floorId)
  const roomIds = new Set(rooms.map(r=>r.id))
  const ids = pointNumbers(project.devices)
  const devices = project.devices.filter(d=>roomIds.has(d.roomId) && (
    layer==='all' || (layer==='ceiling')===(catalog[d.kind]?.mount==='ceiling')
  ))
  return {...project, rooms, devices:devices.map(d=>({...d, pointNo:ids.get(d.id)}))}
}

export function totals(project, catalog) {
  const pricing = project.pricing || {}
  const rooms = new Map(project.rooms.map(r => [r.id, r]))
  const seen = new Set()
  const groups = new Map()
  const errors = []
  for (const device of project.devices) {
    const kind = device.kind
    if (!device.id || seen.has(device.id) || !Object.hasOwn(catalog, kind) || !rooms.has(device.roomId)) {
      errors.push('发现重复点号、未知设备或缺失房间，请先核对点位')
      continue
    }
    seen.add(device.id)
    if (!groups.has(kind)) {
      const spec = catalog[kind]
      const saved = pricing.items?.[kind] || {}
      const example = !Object.hasOwn(saved, 'price')
      const raw = example ? spec.price : saved.price
      const unit = cents(raw)
      if (unit == null && String(raw ?? '').trim()) errors.push(spec.name + '单价请填非负金额，最多八位整数、两位小数')
      groups.set(kind, {
        kind, name: spec.name, brand: saved.brand ?? spec.brand ?? '', model: saved.model ?? spec.model ?? '',
        example, raw, unit, mount:spec.mount, count: 0, inRooms: new Map(), ids: []
      })
    }
    const line = groups.get(kind)
    line.count++
    line.ids.push(device.id)
    line.inRooms.set(device.roomId, (line.inRooms.get(device.roomId) || 0) + 1)
  }
  let hardware = 0
  let pending = 0
  let examples = 0
  const lines = Array.from(groups.values())
  for (const line of lines) {
    line.allocation = floorsOf(project).map(floor=>{
      const locations = Array.from(line.inRooms).filter(([id])=>levelOf(project,rooms.get(id)).id===floor.id)
        .map(([id,count])=>rooms.get(id).name + ' × ' + count).join('、')
      return locations && project.floors?.length ? floor.name + ' · ' + locations : locations
    }).filter(Boolean).join('、')
    line.subtotal = line.unit == null ? null : line.count * line.unit
    if (line.subtotal == null) pending++
    else {
      if (line.example) examples++
      hardware += line.subtotal
    }
  }
  const amount = (key, name) => {
    const value = cents(pricing[key] || 0)
    if (value == null) errors.push(name + '请填非负金额，最多八位整数、两位小数')
    return value ?? 0
  }
  const service = amount('service', '安装调试费')
  const parts = amount('parts', '辅材费')
  const discount = amount('discount', '整单优惠')
  const gross = hardware + parts + service
  if (discount > gross) errors.push('整单优惠不能高于已计入的设备和服务费用')
  if (!Number.isSafeInteger(gross)) errors.push('合计金额超出计算范围')
  const totalCents = errors.length ? null : gross - discount
  const budget = cents(project.budget)
  const balance = !pending && totalCents != null && budget ? budget - totalCents : null
  const status = errors.length ? '需修正' : !lines.length ? '未选设备' :
    [examples && '含示例价', pending && pending + ' 项待核价'].filter(Boolean).join(' · ') || '门店录入价'
  return {
    lines, count: seen.size, hardware, service, parts, discount, gross, totalCents,
    total: totalCents == null ? 0 : totalCents / 100,
    errors, examples, pending, status, balance, budget
  }
}

// Always quote the whole cell and neutralize common spreadsheet formula prefixes.
export function csvText(rows) {
  const csvCell = value => {
    const raw = String(value ?? '')
    const safe = /^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]|^[\t\r\n]/u.test(raw) ? "'" + raw : raw
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function pointRows(project, sheet) {
  const rooms = new Map(project.rooms.map(r => [r.id, r]))
  const lineFor = new Map(sheet.lines.map(l => [l.kind, l]))
  const ids = pointNumbers(project.devices)
  return project.devices.map(device => {
    const room = rooms.get(device.roomId)
    const line = lineFor.get(device.kind)
    if (!room || !line) throw new Error('点位关联不完整，无法导出')
    const floor = levelOf(project,room)
    return [
      pointCode(ids.get(device.id)), floor.name, room.name, line.name, line.brand, line.model, mountName(line.mount),
      (device.u * room.w).toFixed(3), (device.v * room.d).toFixed(3), mountHeight(floor,line.mount,device.height).toFixed(3)
    ]
  })
}

export const pointHeading = ['点号', '楼层', '房间', '设备', '品牌', '型号', '安装面', '距左墙 (m)', '距上墙 (m)', '离地 (m)']
export const quoteHeading = ['设备', '品牌', '型号', '房间分配', '数量', '单价 (元)', '小计 (元)', '价源']
export const quoteNote = '本单供方案沟通，现场条件、税费及最终金额以双方确认的合同为准。示例价仅供演示。'
export const planNote = '以图中各房间左上角为原点，向右、向下计距。高度从完成地面起算。点位需现场复核，不可直接施工。'

export function quoteDocument(project, sheet, date) {
  if (sheet.errors.length) throw new Error(sheet.errors[0])
  if (!sheet.count) throw new Error('请先添加设备')
  const terms = project.pricing || {}
  const lines = sheet.lines.map(l => [l.name, l.brand, l.model, l.allocation, l.count, decimal(l.unit),
    decimal(l.subtotal), l.unit == null ? '待核价' : l.example ? '示例价' : '门店录入'])
  const info = [
    ['项目', project.title, '客户', project.client, '日期', date],
    ['门店', terms.store || '待填写', '有效至', terms.expires || '待约定', '计价状态', sheet.status]
  ]
  const costs = [
    ['设备小计', decimal(sheet.hardware)], ['安装调试', decimal(sheet.service)],
    ['辅材费用', decimal(sheet.parts)], ['整单优惠（扣减）', decimal(sheet.discount)],
    [sheet.pending ? '已计价部分小计' : '项目合计', decimal(sheet.totalCents)]
  ]
  const notes = [terms.scope || '限清单内的设备和列明服务，未列明的土建、水电和拆改另议。', quoteNote]
  if (sheet.pending) notes.unshift('待核价设备暂未计入。')
  return { info, lines, costs, notes }
}
