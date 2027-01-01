import {decorFor,finishFor} from './decor.js'

// One instance = one interactive device, one plan mark and one billable unit.
function product(name,model,price,icon,height,value,u,v,mode='switch'){
  return {name,model,price,icon,height,value,u,v,mode}
}
export const catalog={
  light:product('智能主灯','L-01',680,'Lightbulb',2.7,75,.50,.5,'percent'),
  spot:product('智能筒灯','L-04',198,'LampCeiling',2.8,65,.25,.28,'percent'),
  pendant:product('餐吊灯','L-05',960,'LampCeiling',2.8,70,.5,.5,'percent'),
  curtain:product('电动窗帘','C-01',1290,'Blinds',2.55,80,.5,.05,'percent'),
  ac:product('空调控制器','A-01',460,'AirVent',2.25,25,.79,.055,'temperature'),
  strip:product('氛围灯带','L-02',390,'LampWallUp',.32,45,.08,.64,'percent'),
  tv:product('电视控制器','T-01',260,'Tv',1.15,0,.5,.12),
  speaker:product('智能音箱','S-01',860,'Speaker',.8,0,.86,.72,'percent'),
  lock:product('智能门锁','D-01',2590,'LockKeyhole',1.05,1,.97,.5),
  sensor:product('人体传感器','P-01',235,'Radar',2.2,1,.13,.15),
  hub:product('智能网关','G-01',560,'Router',1.4,1,.72,.84),
  smoke:product('烟雾传感器','F-01',290,'AlarmSmoke',2.7,1,.33,.26),
  leak:product('水浸传感器','W-01',156,'Droplets',.02,1,.83,.22),
  camera:product('安防摄像头','V-01',750,'Cctv',2.3,1,.12,.8),
  panel:product('场景面板','K-01',375,'LayoutGrid',1.3,1,.94,.34),
  air:product('新风控制器','A-02',490,'Wind',1.3,1,.04,.37),
  night:product('感应夜灯','L-03',160,'LampWallDown',.23,0,.35,.92,'percent')
}
for(const [kind,item] of Object.entries(catalog)){
  item.mount=['light','spot','pendant','sensor','smoke'].includes(kind)?'ceiling':
    kind==='speaker'?'table':kind==='leak'?'floor':'wall'
}
export const presets=[
  {id:'home',name:'回家',icon:'House',hour:17},
  {id:'morning',name:'晨起',icon:'Sunrise',hour:8},
  {id:'dinner',name:'用餐',icon:'Utensils',hour:18},
  {id:'cinema',name:'观影',icon:'Clapperboard',hour:21},
  {id:'sleep',name:'睡眠',icon:'MoonStar',hour:23},
  {id:'away',name:'离家',icon:'DoorOpen',hour:12}
]
export const naturalPalette=Object.freeze({wood:'#93745a',accent:'#737970',fabric:'#ede6db',rug:'#d2c7b7'})
export const clamp=(v,min,max)=>Math.min(max,Math.max(min,v))
export function deviceStatus(d){
  const mode=catalog[d.kind].mode
  if(d.kind==='curtain')return d.value?'开合 '+d.value+'%':'已合拢'
  if(d.kind==='lock')return d.value?'已上锁':'已解锁'
  if(!d.value)return '已关闭'
  if(mode==='temperature')return d.value+' °C'
  if(mode==='percent')return (d.kind==='speaker'?'音量 ':'亮度 ')+d.value+'%'
  if(['smoke','leak','sensor','camera'].includes(d.kind))return '监测中'
  return '已开启'
}
export function extent(rooms){
  const x1=Math.min(...rooms.map(r=>r.x-r.w/2)),z1=Math.min(...rooms.map(r=>r.z-r.d/2))
  const x2=Math.max(...rooms.map(r=>r.x+r.w/2)),z2=Math.max(...rooms.map(r=>r.z+r.d/2))
  return {x1,z1,x2,z2,w:x2-x1,d:z2-z1,x:(x1+x2)/2,z:(z1+z2)/2}
}
const defaults={
  living:['light','curtain','ac','strip','panel'],
  bedroom:['light','curtain','ac','night','panel'],
  study:['light','curtain','ac'], kids:['light','curtain','ac','night'],
  kitchen:['light','smoke','leak'], bath:['light','sensor','leak','night'],
  entry:['light','lock','sensor','panel'], balcony:['light','sensor'], dining:['pendant','panel']
}
export const requests={
  speaker:/音箱|音响|音乐|听歌|影院|观影/, tv:/电影|影院|观影|电视|投影|影音/,
  spot:/筒灯|射灯|无主灯/,pendant:/吊灯/,light:/主灯|调光|照明|灯光/,strip:/氛围|灯带|线性灯/,night:/夜灯|起夜|老人|长辈|夜间|夜起|脚灯|适老/,
  camera:/摄像|监控|看护镜头/,lock:/门锁|指纹锁/,sensor:/感应|人体|存在传感|人来灯亮/,
  air:/空气|新风|过敏|鼻炎|净化/,ac:/空调|制冷|恒温|温控|控温/,curtain:/窗帘|遮光|窗纱|遮阳/,
  smoke:/烟雾|烟感|防火/,leak:/水浸|漏水/,panel:/面板|墙控/,hub:/网关|中枢/
}
const targets={spot:['living','entry'],pendant:['dining'],speaker:['living'],tv:['living'],night:['bedroom','entry','bath','kids'],strip:['living','dining'],
  camera:['entry'],lock:['entry'],air:['bedroom','living','kids'],sensor:['entry','bath','living'],smoke:['kitchen'],
  leak:['kitchen','bath'],curtain:['bedroom','living','kids','study'],ac:['bedroom','living','kids','study','dining'],panel:['entry','living'],hub:['entry']}
// Treat the full phrase as one instruction, so "不需要安装" cannot be reversed by "安装".
const negatives='不需要|不安装|不配置|不设置|不增加|不加装|不加|不开启|不使用|不采用|不选|不要|禁用|不装|不用|无需|不想要|拒绝|禁止|取消|不喜欢|不希望|不接入|不想|不考虑|去掉|暂缓|避免|避开|没有|不做|不在家|未考虑|排除|去除|免装|暂不|无(?=孩|娃|儿童|老人|父母|长辈|小孩|摄像|监控)'
const trailingDenial=new RegExp('^(.{1,20}?)('+negatives+')$')
const instruction=new RegExp('('+negatives+')(?:再|去)?(?:安装|配置|增加|开启|装|使用|设置|采用|用)?|需要|安装|配置|想要|增加|希望|喜欢|开启|想装|只装|只用|改用|想用|换成|采用|改为|改成|要','g')
// Both the intake labels and the device rules use the same signed phrases.
export function* demandClauses(text,floors=[]){
  for(const sentence of text.split(/[。；!！?？;\n]/)){
    let deny=false, reset=true, floorMatch
    for(const raw of sentence.split(/[，,]|(?:但是|另外|同时)/)){
      const seg=raw.trim().replace(trailingDenial,'$2$1')
      if(!seg)continue
      const floor=floors.find((f,i)=>seg.includes(f.name)||seg.toLowerCase().includes((i+1)+'f')||seg.includes('一二三四五六'[i]+'楼'))
      if(floor||/全屋|所有楼层/.test(seg)){floorMatch=floor;reset=true;deny=false}
      let pieceStart=0,localDeny=false
      const pieces=[]
      for(const match of seg.matchAll(instruction)){
        pieces.push([seg.slice(pieceStart,match.index),deny,localDeny])
        deny=localDeny=Boolean(match[1])
        pieceStart=match.index+match[0].length
      }
      pieces.push([seg.slice(pieceStart),deny,localDeny])
      yield {seg,reset,floorMatch,pieces}
      reset=false
    }
  }
}
export function analyze(p){
  const text=[p.profile,p.needs,p.preferences].filter(Boolean).join('。')
  const rules=new Map()
  let warm=true, addressed=[]
  for(const {seg,reset,floorMatch,pieces} of demandClauses(text,p.floors)){
    if(reset)addressed=[]
    const pool=floorMatch?p.rooms.filter(r=>r.floor===floorMatch.id):p.rooms
    const chosen=pool.filter(r=>seg.includes(r.name)||(/卧室/.test(seg)&&['bedroom','kids'].includes(r.type)))
    if(chosen.length||/全屋|所有房间/.test(seg))addressed=chosen
    for(const [part,minus,colorDenied] of pieces){
      for(const color of part.matchAll(/冷光|冷白|正白|暖光|暖白|暖黄光/g))warm=color[0].startsWith('暖')!==colorDenied
      const noMainLight=part.includes('无主灯')
      for(const [kind,re] of Object.entries(requests)){
        if(!re.test(part))continue
        let scope=addressed
        if(!scope.length){
          const target=noMainLight&&kind==='light'?'spot':kind
          scope=(minus&&!(noMainLight&&target==='spot'))||/全屋|所有房间/.test(seg)?pool:pool.filter(r=>targets[target]?.includes(r.type))
          if(!scope.length)scope=[pool.find(r=>r.type==='living')||pool[0]].filter(Boolean)
        }
        for(const r of scope){
          rules.set(r.id+':'+kind,kind==='light'&&noMainLight?minus:!minus)
          if(kind==='light'&&minus&&/灯光|照明/.test(part))for(const k of ['strip','night','spot','pendant'])rules.set(r.id+':'+k,false)
        }
      }
    }
  }
  const temp=Number(text.match(/(?:空调|温度|恒温)[^\d。；\n]{0,8}(1[6-9]|2\d|30)(?:\s*[度℃°C]|\b)/)?.[1]||25)
  const explicit=text.match(/(?:亮度|灯光|主灯)[^\d。；\n]{0,8}(100|\d{1,2})\s*%/)
  const brightness=Number(explicit?.[1]??80)
  return {rules,temp,brightness,warm,soft:!explicit&&/夜归|晚归|婴儿|宝宝|不刺眼|柔光|睡眠浅/.test(text)}
}
// A free wall is preferred for a blind. Short shared walls are not treated as usable glazing.
export function exterior(room,rooms){
  const edge=extent([room])
  return ['N','W','E','S'].filter(s=>!rooms.some(r=>{
    if(room.id===r.id||room.floor!==r.floor)return false
    const b=extent([r]), ns='NS'.includes(s)
    const over=ns?Math.min(b.x2,edge.x2)-Math.max(b.x1,edge.x1):Math.min(b.z2,edge.z2)-Math.max(b.z1,edge.z1)
    return over>.04&&Math.abs(({N:b.z2-edge.z1,S:b.z1-edge.z2,E:b.x1-edge.x2,W:b.x2-edge.x1})[s])<.12
  }))
}
export function configure(p,original){
  let stable
  if(original?.rooms){
    stable=new Set(p.rooms.filter(r=>original.rooms.some(o=>o.id===r.id&&o.type===r.type)).map(r=>r.id))
    p.devices=(p.devices||[]).filter(d=>stable.has(d.roomId))
    p.exclusions=(p.exclusions||[]).filter(key=>stable.has(key.split(':')[0]))
  }
  if(!p.floors?.length)p.floors=[{id:'f1',name:'一层',height:2.8,area:p.area,bedrooms:p.bedrooms,planSource:p.planSource,planBase:p.planBase}]
  p.rooms=p.rooms.map(r=>({...r,floor:r.floor||p.floors[0].id}))
  const {rules,...comfort}=analyze(p)
  const primary=(type)=>p.rooms.find(r=>r.type===type)
  const core=primary('entry')||primary('living')||p.rooms[0]
  const devices=[]
  for(const r of p.rooms){
    const base=new Set(defaults[r.type]||['light'])
    const level=p.floors.find(f=>f.id===r.floor)
    const maxHeight=level?.height||2.8
    if(core===r){base.add('hub');base.add('lock')}
    else if(r.type==='entry')base.delete('lock')
    const walls=exterior(r,p.rooms)
    if(!walls.length)base.delete('curtain')
    for(const kind of Object.keys(catalog)){
      const key=r.id+':'+kind
      const old=(p.devices||[]).filter(d=>d.kind===kind&&d.roomId===r.id)
      const allowed=rules.get(key)??base.has(kind)
      const keep=old.filter(d=>d.manual||allowed)
      if(keep.length){
        devices.push(...keep.map(d=>({...d,height:catalog[kind].mount==='ceiling'?maxHeight:Math.min(d.height,maxHeight)})))
        continue
      }
      if(!allowed||p.exclusions?.includes(key))continue
      const {u,v,height,value}=catalog[kind]
      const pos=kind==='curtain'?({N:[.5,.04],W:[.04,.5],E:[.96,.5],S:[.5,.96]}[walls[0]]):null
      const anchorHeight=catalog[kind].mount==='ceiling'?maxHeight:Math.min(maxHeight,height)
      const positions=kind==='spot'?[[.22,.24],[.78,.24],[.22,.76],[.78,.76]]:[pos??[u,v]]
      positions.forEach(([u,v],i)=>devices.push({id:'d'+r.id+'_'+kind+(i||''),roomId:r.id,kind,u,v,height:anchorHeight,value}))
    }
  }
  if(devices.length>200||p.rooms.some(r=>devices.filter(d=>d.roomId===r.id).length>24))throw Error('设备数超出范围，请精简至全屋 200 台、单间 24 台以内')
  p.devices=devices
  p.comfort=comfort
  p.decor=decorFor(p,stable,true)
  // Changing a room's purpose can regenerate an identical default light ID.
  // Old custom actions must not silently start controlling the replacement room.
  const ids=new Set(devices.filter(d=>!stable||stable.has(d.roomId)).map(d=>d.id))
  p.custom=(p.custom||[]).map(s=>({...s,actions:s.actions.filter(a=>ids.has(a.id))})).filter(s=>s.actions.length)
  if(p.overrides)p.overrides=sceneOverrides(p).filter(a=>ids.has(a.id))
  return p
}
function target(mode,r,d,c){
  const type=r.type, bed=['bedroom','kids'].includes(type), lounge=type==='living',hall=type==='entry', meal=['kitchen','dining'].includes(type)
  const shared=lounge||hall||meal
  const values={
    home:[shared?(c.soft?38:c.brightness):bed?32:50,78,lounge?c.temp:0,lounge?55:0,0,0,0],
    morning:[bed?45:meal?82:30,100,0,0,0,0,meal||lounge?22:0],
    dinner:[type==='dining'?92:type==='kitchen'?75:lounge?25:10,35,meal||lounge?c.temp:0,meal?70:25,0,0,shared?28:0],
    cinema:[lounge?6:hall?12:0,0,lounge?c.temp:0,lounge?32:0,0,lounge?1:0,lounge?52:0],
    sleep:[0,0,bed?c.temp:0,0,bed||hall||type==='bath'?16:0,0,0],
    away:[0,55,0,0,0,0,0]
  }[mode]
  const i=['light','curtain','ac','strip','night','tv','speaker'].indexOf(d.kind)
  if(d.kind==='spot'||d.kind==='pendant')return values[0]
  if(i>=0)return values[i]
  if(d.kind==='air')return Number(mode!=='away')
  if(d.kind==='camera')return Number(mode==='away'||mode==='sleep')
  return 1
}
export function validSetting(kind,value){
  if(!Object.hasOwn(catalog,kind)||!Number.isInteger(value))return false
  const {mode}=catalog[kind]
  if(mode==='temperature')return value===0||value>=16&&value<=30
  if(mode==='switch')return value===0||value===1
  return value>=0&&value<=100
}
export const adjustable=kind=>['light','spot','pendant','strip','night','curtain','ac','speaker','tv','air'].includes(kind)

// Keep only the effective device settings. Member names and any other
// annotations belong in the store archive, never in a shared simulation.
export function sceneOverrides(p){
  if(!Array.isArray(p.overrides)||!p.overrides.length)return []
  const devices=new Map(p.devices.map(d=>[d.id,d.kind]))
  const values=new Map()
  for(const action of p.overrides){
    const {scene,id,value}=action||{}
    if(!presets.some(s=>s.id===scene)||typeof id!=='string')continue
    const kind=devices.get(id)
    if(adjustable(kind)&&validSetting(kind,value))values.set(scene+':'+id,{scene,id,value})
  }
  return [...values.values()]
}
export function scenes(p){
  const rooms=new Map(p.rooms.map(r=>[r.id,r]))
  const settings=new Map(sceneOverrides(p).map(a=>[a.scene+':'+a.id,a.value]))
  const defaults=presets.map(s=>({...s,actions:p.devices.map(d=>({
    id:d.id,value:settings.get(s.id+':'+d.id)??target(s.id,rooms.get(d.roomId),d,p.comfort)
  }))}))
  return [...defaults,...(p.custom||[])]
}
export function apply(p,scene){
  const assignments=new Map(scene.actions.map(a=>[a.id,a.value]))
  for(const d of p.devices)if(assignments.has(d.id))d.value=assignments.get(d.id)
  p.hour=scene.hour
  p.scene=scene.id
}
export function makeDemo(){
  function room(type,name,left,top,w,d){
    return {id:type,name,type,w,d,x:left+w/2,z:top+d/2}
  }
  const rooms=[
    room('living','客厅',-6.6,.25,5.9,4.75),room('dining','餐厅',-.7,.25,3.9,4.35),room('kitchen','厨房',3.2,.25,3.4,4.35),
    room('bedroom','主卧',-6.6,-4.95,4.2,5.2),room('kids','儿童房',-2.4,-4.85,3.5,3.65),
    room('study','书房',1.1,-4.85,3.2,3.65),room('bath','卫生间',4.3,-4.85,2.3,3.65),
    room('entry','玄关',-2.4,-1.2,9,1.45)
  ]
  const p=configure({id:'sample',demo:true,title:'云栖雅苑',client:'林女士',area:Math.round(rooms.reduce((n,r)=>n+r.w*r.d,0)),bedrooms:3,
    budget:36000,style:'自然原木',profile:'一家三口，有一个上小学的女儿。',needs:'客厅喜欢看电影、用音箱听歌。客厅增加筒灯。晚间起夜需要脚灯。入户希望自动开灯。',preferences:'喜欢温暖的木色和暖光，空调 25 度。',planSource:'manual',
    palette:{...naturalPalette},rooms})
  apply(p,scenes(p)[0])
  return p
}
// Customer exports never serialize the archive, original plan, images, prices, names of customers or interview text.
export function guestCopy(p){
  const decor=decorFor(p)
  const overrides=sceneOverrides(p)
  const {wood,accent,fabric,rug}=finishFor({palette:p.palette,decor:{scheme:'source',auto:decor.auto}})
  const {temp,brightness,warm,soft}=p.comfort
  return {
    area:p.area,style:p.style,hour:p.hour,scene:p.scene,
    floors:p.floors.map(({id,name,height})=>({id,name,height})),
    rooms:p.rooms.map(({id,x,z,w,d,type,name,floor})=>({id,x,z,w,d,type,name,floor})),
    palette:{wood,accent,fabric,rug},decor,comfort:{temp,brightness,warm,soft},
    ...(overrides.length?{overrides}:{}),
    devices:p.devices.map(({id,roomId,kind,u,v,height,value})=>({id,roomId,kind,u,v,height,value})),
    custom:p.custom.map(({id,name,hour,actions,icon})=>({
      id,name,hour,icon,actions:actions.map(({id,value})=>({id,value}))
    }))
  }
}

export function makeVilla(){
  const floors=[],rooms=[]
  function level(id,name,height,specs){
    const batch=specs.map(([type,name,left,top,w,d],i)=>({id:id+'r'+i,floor:id,type,name,x:left+w/2,z:top+d/2,w,d}))
    rooms.push(...batch)
    floors.push({id,name,height,area:batch.reduce((a,r)=>a+r.w*r.d,0),bedrooms:Math.max(1,batch.filter(r=>['bedroom','study','kids'].includes(r.type)).length),planSource:'manual'})
  }
  level('f1','一层',3.3,[
    ['living','会客厅',-6,-.5,7,5],['dining','餐厅',1,-.5,5,5],
    ['bedroom','长辈房',-6,-4.5,4,4],['entry','玄关',-2,-4.5,2.5,4],
    ['bath','客卫',.5,-4.5,2,4],['kitchen','厨房',2.5,-4.5,3.5,4]
  ])
  level('f2','二层',3,[
    ['bedroom','主卧',-6,-4.5,4.5,5],['kids','儿童房',-1.5,-4.5,4,5],['study','书房',2.5,-4.5,3.5,5],
    ['bath','主卫',-6,.5,3.5,4],['entry','楼厅',-2.5,.5,4,4],['living','家庭厅',1.5,.5,4.5,4]
  ])
  level('f3','三层',2.9,[
    ['living','影音室',-5,-3.5,6,5],['study','茶室',1,-3.5,4,5],['balcony','露台',-5,1.5,10,2]
  ])
  const p=configure({id:'villa',demo:true,title:'松庭别墅',client:'陈先生',area:286,bedrooms:4,planSource:'manual',budget:68000,
    style:'烟灰胡桃',palette:{wood:'#90604b',accent:'#48616c',fabric:'#c6beb2',rug:'#958c83'},
    profile:'三代同堂，长辈住一层，二层有孩子和书房。',needs:'一层会客厅要筒灯和音响。二层儿童房要新风。三层影音室需要观影、筒灯。一层玄关要监控。',preferences:'喜欢暖光。空调设为 24 度。',rooms,floors})
  p.custom.push({id:'path',name:'夜间起身',hour:23,icon:'MoonStar',actions:p.devices.filter(d=>['light','night','strip','pendant','spot'].includes(d.kind)).map(d=>({id:d.id,value:d.kind==='night'?20:0}))})
  apply(p,scenes(p)[0])
  return p
}
