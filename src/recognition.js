import { demandClauses, requests } from './model.js'

// Geometry is in metres. A plan's image and its rooms always use the same transform.
export const roomTypes = Object.freeze({
  living: '客厅', bedroom: '卧室', dining: '餐厅', kitchen: '厨房', bath: '卫生间',
  kids: '儿童房', study: '书房', entry: '玄关', balcony: '阳台'
})
export const limit = 12
const round = n => Math.round(n * 1e5) / 1e5
export const extent = r => [r.x - r.w / 2, r.z - r.d / 2, r.x + r.w / 2, r.z + r.d / 2]
export function rect([x1,z1,x2,z2]) {
  return { x: round((x1+x2)/2), z: round((z1+z2)/2), w: round(Math.abs(x2-x1)), d: round(Math.abs(z2-z1)) }
}
export const floorArea = rooms => rooms.reduce((total, r) => total + r.w*r.d, 0)
function checkArea(n) {
  if (!(Number.isFinite(n) && n >= 30 && n <= 500)) throw Error('请填写 30 至 500 ㎡ 的面积')
}
export function checkLayout(rooms) {
  if (!rooms?.length || rooms.length > limit) return '请保留 1 至 12 个房间'
  const ids = new Set()
  for (const [i, r] of rooms.entries()) {
    if (!r || typeof r.id !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(r.id) ||
        ids.has(r.id) || r.id in Object.prototype || !Object.hasOwn(roomTypes, r.type)) return '房间编号或用途无效'
    ids.add(r.id)
    if (typeof r.name !== 'string' || !r.name.trim() || r.name.length > 16) return '房间名称应为 1 至 16 个字'
    if (![r.w,r.d,r.x,r.z].every(Number.isFinite) || Math.abs(r.x) > 100 || Math.abs(r.z) > 100 ||
        Math.max(r.w,r.d) > 32 || Math.min(r.w,r.d) < 1) return r.name + '的位置超出范围，或边长不在 1 至 32 米内'
    for (let j = 0; j < i; j++) {
      const s = rooms[j]
      if (Math.abs(r.x-s.x) + 0.0001 < (r.w+s.w)/2 && Math.abs(r.z-s.z) + 0.0001 < (r.d+s.d)/2)
        return r.name + '与' + s.name + '重叠，请拖动或缩小房间'
    }
  }
  return ''
}
export function resizePlan(rooms, planBase, area) {
  checkArea(area)
  if (!floorArea(rooms)) throw Error('请先画出房间，再匹配面积')
  const scale = Math.sqrt(area/floorArea(rooms))
  const grow = r => ({ ...r, ...rect(extent(r).map(n => n * scale)) })
  return { rooms: rooms.map(grow), planBase: planBase ? grow(planBase) : null }
}

export const floorNames=['一层','二层','三层','四层','五层','六层']
export function levelsOf(p) {
  const floors=p.floors?.length?p.floors:[{id:'f1',name:'一层',height:2.8,area:p.area,bedrooms:p.bedrooms,
    planSource:p.planSource,planBase:p.planBase}]
  return floors.map((floor,i)=>{
    const rooms=p.rooms.filter(r=>(r.floor||floors[0].id)===floor.id)
    const beds=rooms.filter(r=>['bedroom','study','kids'].includes(r.type)).length
    return {...floor, name:floor.name || floorNames[i], height:floor.height??2.8,
      area:floor.area??Math.round(floorArea(rooms)*100)/100, bedrooms:floor.bedrooms??Math.max(1,Math.min(4,beds)),
      planSource:floor.planSource||'manual', planBase:floor.planBase || null, rooms}
  })
}
export function combineLevels(levels) {
  if(!levels.length || levels.length>floorNames.length) throw Error('请保留 1 至 6 层')
  const names=new Set(), ids=new Set(), roomIds=new Set(), floors=[], rooms=[]
  let area=0
  for (const level of levels) {
    const name=level.name.trim()
    if(!name || name.length>12 || names.has(name)) throw Error('楼层名称请填 1 至 12 字，且不能重名')
    if(!level.id || ids.has(level.id)) throw Error('楼层编号无效或重复')
    if(!Number.isFinite(level.height) || level.height<2.4 || level.height>6) throw Error(name+'的层高须在 2.4 至 6 米之间')
    checkArea(level.area)
    const issue=checkLayout(level.rooms)
    if(issue) throw Error(name+' · '+issue)
    names.add(name)
    ids.add(level.id)
    floors.push({id:level.id,name,height:level.height,area:level.area,bedrooms:level.bedrooms,
      planSource:level.planSource,planBase:level.planBase})
    area+=level.area
    for (const room of level.rooms) {
      if(roomIds.has(room.id)) throw Error('不同楼层的房间编号不能重复')
      roomIds.add(room.id)
      rooms.push({...room,floor:level.id})
    }
  }
  return {floors,rooms,area:round(area)}
}

function scorePhrases(phrases, keyword) {
  let answer = 0
  for (const [part,negative] of phrases) if (keyword.test(part)) answer=negative ? -1 : 1
  return answer
}
export function readBrief(text,floors) {
  const single = text.normalize('NFKC').replace(/(?<=\d),(?=\d{3}\b)/g,'')
  const amount = single.match(/(?:预算|总价上限|造价)[^。；，\n\d]{0,10}([\d]+(?:\.\d+)?)\s*([wW万千kK])?/)
  const budget = amount ? Math.round(+amount[1] * (/[千Kk]/.test(amount[2]) ? 1000 : /[万wW]/.test(amount[2]) ? 10000 : 1)) : 0
  const size = +(single.match(/(?:面积|户型)[^\d\n]{0,5}(\d{2,3}(?:\.\d+)?)(?:\s*(?:平|m2|m²))?/i) ||
    single.match(/(\d{2,3}(?:\.\d+)?)\s*(?:平米|平方米|平房|平[，。\s]|平$|m2|m²)/i) || [])[1]
  const count = single.match(/([一两二三四1-4])\s*(?:室|居|房)/)?.[1]
  const labels = []
  const phrases = [...demandClauses(text,floors)].flatMap(clause=>clause.pieces)
  for (const [label,re] of [
    ['亲子', /孩子|儿童|宝宝|女儿|儿子|小朋友|幼儿|小孩|亲子|娃/],
    ['长辈', /长辈|父母|老人|公婆|父亲|母亲|爸妈|三代|爷爷|奶奶/],
    ['办公', /书房|办公|工作室|居家工作|阅读/],
    ['观影', /观影|影院|电影|投影/], ['睡眠', /睡眠|助眠|睡前|晚安/], ['起夜', /起夜|夜灯|夜间照明/],
    ['窗帘', requests.curtain], ['摄像', requests.camera], ['门锁', requests.lock], ['空调', requests.ac], ['照明', /灯光|照明|调光/]
  ]) {
    const score = scorePhrases(phrases,re)
    if (score) labels.push({label, excluded: score < 0})
  }
  return {
    budget: budget > 0 && budget <= 99999999 ? budget : null,
    area: size >= 30 && size <= 500 ? size : null,
    bedrooms: count ? ({一:1,两:2,二:2,三:3,四:4})[count] || +count : null,
    labels
  }
}
function suites(text, count) {
  const wants = readBrief(text).labels.filter(l=>!l.excluded).map(l=>l.label)
  const options = [['bedroom', '主卧']]
  if (wants.includes('亲子')) options.push(['kids','儿童房'])
  if (wants.includes('长辈')) options.push(['bedroom','长辈房'])
  if (wants.includes('办公')) options.push(['study','书房'])
  options.push(['bedroom','次卧'],['bedroom','客卧'],['bedroom','卧室 4'])
  return options.slice(0,count)
}
export function template(area, bedrooms, text = '') {
  checkArea(area)
  if (!Number.isInteger(bedrooms) || bedrooms < 1 || bedrooms > 4) throw Error('请选择一至四室')
  const rooms = []
  const width = Math.sqrt(area * (bedrooms < 3 ? 1.1 : 1.42)), depth = area / width
  function add(type, left, top, right, bottom, name = roomTypes[type]) {
    const geo = rect([(left-.5)*width, (top-.5)*depth, (right-.5)*width, (bottom-.5)*depth])
    rooms.push({type, id:'r'+(1+rooms.length), name, ...geo})
  }
  const shaft = bedrooms === 1 ? .63 : bedrooms === 2 ? .74 : .8
  const divider = bedrooms === 1 ? .37 : .44
  const service = area >= 72
  add('living', 0, divider, service ? .47 : .68, 1)
  if (service) add('dining', .47, divider, .74, 1)
  const right = service ? .74 : .68
  add('kitchen', right, divider, 1, .77)
  add('entry', right, .77, 1, 1)
  add('bath', shaft, 0, 1, divider)
  const row = suites(text, bedrooms)
  row.forEach(([type,name], i)=>add(type, shaft * i / bedrooms, 0, shaft * (i+1) / bedrooms, divider, name))
  return rooms
}

// Seek long parallel wall segments in both directions. The join threshold is relative to the
// shorter side so an elongated scan doesn't bridge unrelated objects along its long edge.
function walls(gray,W,H,threshold) {
  const out = new Uint8Array(W*H)
  const side = Math.min(W,H), span = Math.max(4, Math.round(side*.055)), gap = Math.round(side*.115)
  for (const horizontal of [true,false]) {
    const lines = horizontal ? H : W, length = horizontal ? W : H
    const step = horizontal ? 1 : W, stride = horizontal ? W : 1
    for (let line=0; line<lines; line++) {
      const base = line*stride
      let start = -1, stop = -Infinity
      for (let p=0; p<=length; p++) {
        if (p<length && gray[base+p*step]<threshold) {
          if (start<0) start=p
        } else if (start>=0) {
          if (p-start>=span) {
            if (start-stop <= gap) start=stop
            for (let k=start; k<p; k++) out[base+k*step]=1
            stop=p
          }
          start=-1
        }
      }
    }
  }
  return out
}

// Scanline flood fill gives connected light regions; thin gaps and text noise are discarded.
function regions(mask,W,H) {
  const runs = [], found=[]
  function add(p) {
    let a=p, b=p
    while (a%W && !mask[a-1]) a--
    while ((b+1)%W && !mask[b+1]) b++
    mask.fill(1,a,b+1)
    runs.push(a,b)
  }
  for (let p=0; p<mask.length; p++) {
    if (mask[p]) continue
    add(p)
    let l=W, t=H, r=0, b=0, count=0
    while (runs.length) {
      const end=runs.pop(), start=runs.pop(), row=Math.floor(start/W)
      l=Math.min(l,start%W); t=Math.min(t,row)
      r=Math.max(r,end%W+1); b=Math.max(b,row+1)
      count+=end-start+1
      for (let pos=start; pos<=end; pos++) {
        if (row>0 && !mask[pos-W]) add(pos-W)
        if (row<H-1 && !mask[pos+W]) add(pos+W)
      }
    }
    if (l && t && r<W && b<H && count>W*H*.008 && Math.min(r-l,b-t)>Math.min(W,H)*.075 &&
        count / ((r-l)*(b-t)) > .78) found.push([l,t,r,b])
  }
  const area = box => (box[2]-box[0])*(box[3]-box[1])
  const chosen=[]
  for (const box of found.sort((a,b)=> area(b)-area(a))) {
    if (!chosen.some(([l,t,r,b])=>box[0]<r && box[2]>l && box[1]<b && box[3]>t)) chosen.push(box)
  }
  return chosen
}
export function recognize({width:W,height:H,data},area,bedrooms=3,text='') {
  checkArea(area)
  if (![W,H].every(n=>Number.isInteger(n) && n>0 && n<=1400) || data?.length!==W*H*4)
    throw Error('图像尺寸或数据无效')
  const gray = new Uint8Array(W*H)
  for (let p=0,q=0; p<gray.length; p++,q+=4) {
    const y = .299*data[q]+.587*data[q+1]+.114*data[q+2]
    gray[p] = Math.round(255-(255-y)*data[q+3]/255)
  }
  const passes = [96,155,198].map(n=>regions(walls(gray,W,H,n),W,H))
  const score = pass => pass.slice(0,limit).reduce((sum,[l,t,r,b])=>sum + Math.sqrt((r-l)*(b-t)),0)
  const best = passes.sort((a,b)=>score(b)-score(a))[0]
  const boxes = best.slice(0, limit)
  // Merge opposing inner edges of a wall into a shared centre line.
  for (const axis of [0,1]) {
    const map = new Map()
    const positions = [...new Set(boxes.flatMap(b=>[b[axis],b[axis+2]]))].sort((a,b)=>a-b)
    const tolerance = Math.min(W,H)*.039
    for (let i=0; i<positions.length;) {
      const nearby = []
      const first = positions[i]
      while (i<positions.length && positions[i]-first <= tolerance) nearby.push(positions[i++])
      nearby.forEach(p=>map.set(p,(first+nearby.at(-1))/2))
    }
    for (const box of boxes) for (const k of [axis,axis+2]) box[k]=map.get(box[k])
  }
  const filled = boxes.reduce((sum,[l,t,r,b])=>sum + (r-l)*(b-t),0)
  const scale = Math.sqrt(area/(filled || W*H*.75))
  const rooms = boxes.map(([l,t,r,b],i)=>{
    return {id:'p'+(i+1), ...rect([(l-W/2)*scale,(t-H/2)*scale,(r-W/2)*scale,(b-H/2)*scale])}
  })
  return {rooms:assignTypes(rooms,bedrooms,text), count:best.length, image:{w:W*scale, d:H*scale, x:0,z:0}}
}
export function assignTypes(rooms,bedrooms,text) {
  const roles = [['living','客厅'],...suites(text,bedrooms), ['dining','餐厅'], ['kitchen','厨房'], ['bath','卫生间'], ['entry','玄关']]
  if(rooms.length<=bedrooms+3) roles.splice(bedrooms+1,1)
  return rooms.map((room,i)=>{
    const [type,name]=roles[i]??['entry','空间 '+(i+1)]
    return {...room,type,name}
  })
}

// Quantize the image, then use a dark warm midtone for wood and a common saturated hue for accents.
export function colors(data) {
  const bins=new Map()
  for (let i=0; i<data.length; i+=4) {
    if (data[i+3]<100) continue
    const rgb=[data[i],data[i+1],data[i+2]], id=rgb.map(v=>v>>5).join('')
    if (!bins.has(id)) bins.set(id,{n:0,sum:[0,0,0]})
    const bin=bins.get(id)
    bin.n++
    rgb.forEach((v,k)=>bin.sum[k]+=v)
  }
  if (!bins.size) throw Error('参考图中未找到可用的色彩')
  const list = [...bins.values()].map(({sum,n})=>{
    const rgb=sum.map(x=>x/n)
    return {rgb,n:Math.sqrt(n),y:.299*rgb[0]+.587*rgb[1]+.114*rgb[2],c:Math.max(...rgb)-Math.min(...rgb)}
  })
  function pick(weight, neutral, mix) {
    const winner=list.reduce((a,b)=>weight(a)>weight(b)?a:b)
    return '#'+winner.rgb.map((v,i)=>Math.round(v*(1-mix)+neutral[i]*mix).toString(16).padStart(2,'0')).join('')
  }
  const match = (v,target)=>1/(1+Math.abs(target-v)/32)
  return {
    wood:pick(b=>b.n*match(b.y,135)*(b.rgb[0]>b.rgb[2]?2:1), [162,119,75],.52),
    accent:pick(b=>b.n*match(b.y,112)*(18+b.c)*(b.rgb[0]<Math.max(b.rgb[1],b.rgb[2])?2.4:1), [78,82,74],.24),
    fabric:pick(b=>b.n*match(b.y,212), [240,233,219],.48),
    rug:pick(b=>b.n*match(b.y,166), [196,183,164],.45)
  }
}
