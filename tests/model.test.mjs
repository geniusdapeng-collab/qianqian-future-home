import test from 'node:test'
import assert from 'node:assert/strict'
import {
  catalog, presets, clamp, deviceStatus, extent, exterior, analyze, configure, scenes, apply, guestCopy, makeDemo, makeVilla, naturalPalette
} from '../src/model.js'
import {customerHtml} from '../src/pack.js'
import {readBrief} from '../src/recognition.js'
import {choiceFor,finishFor,decorName,decorFor,themes} from '../src/decor.js'

const sampleRoom=(id,type='living',x=0,z=0,floor='f1')=>({id,type,name:id,x,z,w:4,d:4,floor})
const inRoom=(p,id,kind)=>p.devices.filter(d=>d.roomId===id&&d.kind===kind)
const value=(p,id,kind)=>inRoom(p,id,kind)[0]?.value
function scene(p,id) {
  const match=scenes(p).find(s=>s.id===id)
  assert.ok(match,'未找到场景 '+id)
  apply(p,match)
  assert.equal(p.hour,match.hour)
  assert.equal(p.scene,id)
}
function validate(p) {
  assert.equal(new Set(p.devices.map(d=>d.id)).size,p.devices.length)
  assert.equal(new Set(p.rooms.map(r=>r.id)).size,p.rooms.length)
  for (const d of p.devices) {
    const r=p.rooms.find(r=>r.id===d.roomId)
    assert.ok(r)
    const f=p.floors.find(f=>f.id===r.floor)
    assert.ok(f)
    const spec=catalog[d.kind]
    assert.ok(spec)
    assert.ok(d.u>=0&&d.u<=1&&d.v>=0&&d.v<=1)
    assert.ok(d.height>=0&&d.height<=f.height)
    if(spec.mount==='ceiling')assert.equal(d.height,f.height)
    if(spec.mode==='switch') assert.ok([0,1].includes(d.value))
    if(spec.mode==='percent') assert.ok(d.value>=0&&d.value<=100)
    if(spec.mode==='temperature') assert.ok(!d.value||(d.value>=16&&d.value<=30))
  }
}

test('默认方案各自独立，房间和设备一一归属，重新配置不加量',()=>{
  assert.deepEqual(makeDemo().palette,naturalPalette)
  for(const [make,count,floors,rooms] of [[makeDemo,39,1,8],[makeVilla,73,3,15]]) {
    const p=make(), prior=structuredClone(p)
    validate(p)
    assert.equal(p.devices.length,count)
    assert.equal(p.floors.length,floors)
    assert.equal(p.rooms.length,rooms)
    assert.equal(p.area,Math.round(p.rooms.reduce((sum,r)=>sum+r.w*r.d,0)))
    assert.equal(p.devices.filter(d=>d.kind==='hub').length,1)
    assert.equal(p.devices.filter(d=>d.kind==='lock').length,1)
    assert.equal(p.scene,'home')
    assert.deepEqual(configure(structuredClone(p),p).devices,p.devices)
    scene(p,'away')
    assert.deepEqual(make(),prior)
  }
})

test('档案标签与实际推荐使用同一组肯定和否定规则',()=>{
  const rooms=[sampleRoom('客厅')]
  for(const [label,kind,noun] of [['摄像','camera','摄像头'],['空调','ac','空调'],['窗帘','curtain','窗帘'],['门锁','lock','门锁']]) {
    for(const [needs,expected] of [
      ['不使用'+noun,false],['不设置'+noun,false],['不安装'+noun,false],['不希望配置'+noun,false],
      ['客厅'+noun+'不要',false],['不需要安装'+noun+'，改成需要'+noun,true],
      ['不要摄像头、空调、窗帘、门锁',false],['客厅希望安装'+noun,true]
    ]) {
      const score=readBrief(needs).labels.find(s=>s.label===label)
      assert.ok(score,needs)
      assert.equal(!score.excluded,expected,needs)
      assert.equal(configure({rooms,needs}).devices.some(d=>d.kind===kind),expected,needs)
    }
  }
})

test('目录与状态文案覆盖开关、音量、窗帘开合、温度、亮度及监测',()=>{
  assert.equal(new Set(Object.values(catalog).map(d=>d.model)).size,Object.keys(catalog).length)
  for(const spec of Object.values(catalog)) {
    assert.ok(['ceiling','table','floor','wall'].includes(spec.mount))
    assert.ok(spec.price>0&&spec.name&&spec.icon)
  }
  for(const [kind,level,description] of [
    ['curtain',0,'已合拢'],['curtain',100,'开合 100%'],['lock',1,'已上锁'],['lock',0,'已解锁'],
    ['ac',0,'已关闭'],['ac',16,'16 °C'],['ac',30,'30 °C'],['speaker',67,'音量 67%'],
    ['spot',100,'亮度 100%'],['night',1,'亮度 1%'],['hub',1,'已开启'],['tv',0,'已关闭'],
    ...['smoke','camera','leak','sensor'].map(kind=>[kind,1,'监测中'])
  ])assert.equal(deviceStatus({kind,value:level}),description)
  assert.deepEqual([-1,0,33,100,101].map(n=>clamp(n,0,100)),[0,0,33,100,100])
})

test('同一层共墙不装默认窗帘，异层及仅角点接触不封堵外窗',()=>{
  const r=sampleRoom('中心')
  const adjacent=[['北',0,-4],['西',-4,0],['东',4,0],['南',0,4]].map(([id,x,z])=>sampleRoom(id,'bath',x,z))
  const rooms=[r,...adjacent]
  assert.deepEqual(extent(rooms),{x1:-6,x2:6,z1:-6,z2:6,x:0,z:0,w:12,d:12})
  assert.deepEqual(exterior(r,rooms),[])
  assert.equal(inRoom(configure({rooms}),r.id,'curtain').length,0)
  for(const [i,side,u,v] of [[0,'N',.5,.04],[1,'W',.04,.5],[2,'E',.96,.5],[3,'S',.5,.96]]) {
    const free=rooms.filter(s=>s!==adjacent[i])
    assert.deepEqual(exterior(r,[...free,{...adjacent[i],floor:'f2'},sampleRoom('斜角','bath',4,4)]),[side])
    const [blind]=inRoom(configure({rooms:free}),r.id,'curtain')
    assert.deepEqual([blind.u,blind.v],[u,v])
  }
})

test('房间专属、楼层别名及否定列表按范围生效，同名房间各自控制',()=>{
  const floors=[{id:'f1',name:'一层',height:3.6},{id:'f2',name:'二层',height:2.4}]
  const rooms=floors.map(({id})=>({...sampleRoom('room'+id,'living',0,0,id),name:'客厅'}))
  const p=configure({rooms,floors,profile:'全屋不装摄像头。',needs:'一楼客厅要监控和筒灯。2F 客厅不需要安装空调、窗帘。',preferences:'二层客厅想要音响。'})
  assert.equal(inRoom(p,'roomf1','camera').length,1)
  assert.equal(inRoom(p,'roomf2','camera').length,0)
  assert.equal(inRoom(p,'roomf1','speaker').length,0)
  assert.equal(inRoom(p,'roomf2','speaker').length,1)
  assert.equal(inRoom(p,'roomf2','ac').length,0)
  assert.equal(inRoom(p,'roomf2','curtain').length,0)
  assert.equal(inRoom(p,'roomf1','ac').length,1)
  assert.deepEqual(inRoom(p,'roomf1','spot').map(({u,v,height})=>[u,v,height]),
    [[.22,.24,3.6],[.78,.24,3.6],[.22,.76,3.6],[.78,.76,3.6]])
  validate(p)
})

test('否定动词和后置否定不反转，拒绝无主灯不会撤掉主灯',()=>{
  const rooms=[sampleRoom('客厅'),sampleRoom('卧室','bedroom',4)]
  for (const needs of ['不配置摄像头','不希望安装摄像头','不想要摄像头','不使用摄像头','摄像头不安装','不要安装摄像头']) {
    const p=configure({rooms,needs})
    assert.ok(!p.devices.some(d=>d.kind==='camera'),needs)
  }
  const p=configure({rooms,needs:'客厅不安装窗帘。卧室窗帘不要。客厅无主灯。卧室不要无主灯。'})
  assert.ok(!p.devices.some(d=>d.kind==='curtain'))
  assert.equal(inRoom(p,'客厅','spot').length,4)
  assert.equal(inRoom(p,'客厅','light').length,0)
  assert.equal(inRoom(p,'卧室','light').length,1)
  assert.equal(inRoom(p,'卧室','spot').length,0)
  const off=configure({rooms,needs:'客厅筒灯、氛围灯、夜灯和吊灯。全屋取消照明。'})
  assert.ok(!off.devices.some(d=>['light','spot','pendant','strip','night'].includes(d.kind)))
})

test('冷暖偏好识别否定及最后选择，明示亮度覆盖柔光建议，温度拒绝越界',()=>{
  const rooms=[sampleRoom('客厅')]
  for(const [preferences,warm] of [['不喜欢冷光',true],['喜欢正白',false],['不想用暖光',false],
    ['改用冷白，最后想用暖光',true],['不配置摄像头，暖白光',true],['希望暖光，改用冷光',false]]) {
    assert.equal(analyze({rooms,preferences}).warm,warm,preferences)
  }
  for(const [preferences,brightness,temp] of [
    ['有宝宝，空调 15 度',38,25],['柔光，空调 31 度',38,25],
    ['宝宝睡眠浅，主灯亮度 0%，空调 16 度',0,16],['夜归，灯光 100%，空调 30 度',100,30],
    ['主灯 101%，空调 23 度',80,23]
  ]) {
    const p=configure({rooms,preferences})
    scene(p,'home')
    assert.equal(value(p,'客厅','light'),brightness,preferences)
    assert.equal(value(p,'客厅','ac'),temp,preferences)
  }
})

test('六个预设在多层完整执行，观影、起夜、离家的目标数值可复现',()=>{
  const p=makeVilla()
  const ids=p.devices.map(d=>d.id)
  assert.deepEqual(presets.map(s=>s.id),['home','morning','dinner','cinema','sleep','away'])
  for(const s of scenes(p).slice(0,presets.length)) {
    assert.deepEqual(s.actions.map(a=>a.id),ids)
    apply(p,s)
    validate(p)
    const state=structuredClone(p)
    apply(p,s)
    assert.deepEqual(p,state)
  }
  for(const [mode,kind,room,expected] of [
    ['home','ac','会客厅',24],['morning','light','儿童房',45],['dinner','pendant','餐厅',92],
    ['cinema','spot','影音室',6],['cinema','tv','影音室',1],['cinema','speaker','影音室',52],
    ['cinema','curtain','家庭厅',0],['cinema','light','主卧',0],['sleep','night','长辈房',16],
    ['sleep','ac','主卧',24],['sleep','camera','玄关',1],['away','air','儿童房',0],['away','lock','玄关',1]
  ]) {
    scene(p,mode)
    assert.equal(value(p,p.rooms.find(r=>r.name===room).id,kind),expected,mode+' '+room)
  }
})

test('跨层自定义场景只改变勾选的设备，当前模式与时间同步',()=>{
  const p=makeVilla()
  scene(p,'cinema')
  const snapshot=new Map(p.devices.map(d=>[d.id,d.value]))
  const route=p.custom.find(s=>s.id==='path')
  scene(p,'path')
  const floors=new Set()
  for(const d of p.devices) {
    const action=route.actions.find(a=>a.id===d.id)
    if(action)floors.add(p.rooms.find(r=>r.id===d.roomId).floor)
    assert.equal(d.value,action?.value??snapshot.get(d.id))
  }
  assert.equal(floors.size,3)
  assert.equal(p.hour,23)
  assert.ok(p.devices.some(d=>d.kind==='night'&&d.value===20))
  assert.ok(p.devices.some(d=>d.kind==='tv'&&d.value===1))
})

test('人工新增与移动点位可保留，删除排除重建且清理空场景，房间改用途再重配',()=>{
  const original=makeDemo()
  const p=structuredClone(original)
  const light=inRoom(p,'living','light')[0]
  Object.assign(light,{u:.28,v:.61,pointNo:122})
  const extra={id:'manual',roomId:'living',kind:'camera',height:2.9,u:.1,v:.2,value:0,manual:true}
  p.devices.push(extra)
  const removed=inRoom(p,'living','ac')[0]
  p.devices=p.devices.filter(d=>d.id!==removed.id)
  p.exclusions=['living:ac']
  p.custom=[
    {id:'partial',hour:17,actions:[{id:light.id,value:12},{id:removed.id,value:22}]},
    {id:'empty',hour:12,actions:[{id:removed.id,value:26}]}
  ]
  p.needs+='全屋不配置摄像头。'
  p.floors[0].height=2.4
  configure(p,original)
  validate(p)
  assert.deepEqual(inRoom(p,'living','light')[0],{...light,height:2.4})
  assert.deepEqual(inRoom(p,'living','camera'),[{...extra,height:2.4}])
  assert.equal(inRoom(p,'living','ac').length,0)
  assert.deepEqual(p.custom,[{id:'partial',hour:17,actions:[{id:light.id,value:12}]}])
  const changed=structuredClone(p)
  changed.rooms.find(r=>r.id==='living').type='study'
  changed.rooms=changed.rooms.filter(r=>r.id!=='kitchen')
  configure(changed,p)
  assert.equal(inRoom(changed,'living','camera').length,0)
  assert.equal(inRoom(changed,'living','ac').length,1)
  assert.deepEqual(changed.exclusions,[])
  assert.ok(!changed.devices.some(d=>d.roomId==='kitchen'))
  assert.equal(inRoom(changed,'living','light')[0].pointNo,undefined)
  assert.deepEqual(changed.custom,[])
  validate(changed)
})

test('房间用途改变，即使自动设备编号复用也不把旧场景指向新用途的房间',()=>{
  const prior=makeDemo()
  const first=inRoom(prior,'living','light')[0], second=inRoom(prior,'study','light')[0]
  const actions=[{id:first.id,value:5},{id:second.id,value:70}]
  prior.custom=[{id:'movie',name:'客厅看片',actions:[actions[0]]},{id:'evening',name:'夜读',actions}]
  const updated=structuredClone(prior)
  const room=updated.rooms.find(r=>r.id==='living')
  room.name='浴室'
  room.type='bath'
  configure(updated,prior)
  assert.equal(inRoom(updated,'living','light')[0].id,first.id)
  assert.deepEqual(updated.custom,[{id:'evening',name:'夜读',actions:[actions[1]]}])
  assert.equal(prior.custom.length,2)
})

test('单间 24 台和全屋 200 台允许，再增加一台拒绝且原方案不变',()=>{
  function filled(count,perRoom) {
    const rooms=Array.from({length:count},(_,i)=>sampleRoom('r'+i,'balcony',4*i))
    const p=configure({rooms})
    for(const r of rooms) {
      const assigned=p.devices.filter(d=>d.roomId===r.id).length
      for(let i=assigned;i<perRoom;i++)
        p.devices.push({id:r.id+'m'+i,roomId:r.id,kind:'light',height:2.8,u:i/25,v:.6,value:71,manual:true})
    }
    return configure(p)
  }
  for(const [count,perRoom] of [[1,24],[10,20]]) {
    const p=filled(count,perRoom)
    assert.equal(p.devices.length,count*perRoom)
    validate(p)
    const exceeded=structuredClone(p)
    exceeded.devices.push({...exceeded.devices[0],id:'over-limit',manual:true})
    assert.throws(()=>configure(exceeded,p),/200 台、单间 24 台/)
    assert.equal(p.devices.length,count*perRoom)
  }
})

test('零设备方案不虚构场景动作，未引用设备保持原值',()=>{
  const p=configure({rooms:[sampleRoom('天台','balcony')],exclusions:['天台:light','天台:sensor','天台:hub','天台:lock']})
  assert.deepEqual(p.devices,[])
  assert.ok(scenes(p).every(s=>!s.actions.length))
  const demo=makeDemo(),before=structuredClone(demo.devices)
  apply(demo,{id:'empty',hour:8,actions:[{id:'retired',value:99}]})
  assert.deepEqual(demo.devices,before)
})

test('客户副本仅保留试演字段，深层额外资料不外带，调整不回写原方案',()=>{
  const p=makeVilla()
  Object.assign(p,{title:'私密标题',client:'私密客户',profile:'私密档案',needs:'私密报告',preferences:'私密偏好',
    pricing:{store:'私密门店'},refs:[{src:'私密参考图'}],planBase:{src:'私密底图'},revision:4,exclusions:['私密操作']})
  p.floors[0].planBase={src:'私密分层底图'}
  p.rooms[0].notes='私密备注'
  p.devices[0].price='私密价格'
  p.palette.src='私密色卡'
  p.comfort.notes='私密温控备注'
  p.custom[0].actions[0].price='私密动作备注'
  const original=structuredClone(p),guest=guestCopy(p)
  assert.deepEqual(Object.keys(guest).sort(),['area','comfort','custom','decor','devices','floors','hour','palette','rooms','scene','style'])
  assert.doesNotMatch(JSON.stringify(guest),/私密/)
  assert.deepEqual(scenes(guest).map(s=>s.id),scenes(p).map(s=>s.id))
  scene(guest,'path')
  guest.custom[0].actions[0].value=91
  guest.comfort.warm=false
  guest.palette.accent='#ffffff'
  assert.deepEqual(p,original)
})

test('便携演示内嵌 JSON 可回读，特殊名称不破坏脚本或替换占位符',()=>{
  const p=makeVilla()
  p.rooms[0].name='家庭<厅>&$&'
  p.floors[0].name='露台</script>'
  p.custom[0].name='起身“轻声”'
  const html=customerHtml('<main><!--CUSTOMER--></main>',p)
  assert.equal(html.match(/<\/script>/g)?.length,1)
  assert.ok(!html.includes('<!--CUSTOMER-->'))
  const content=html.match(/<script id="data" type="application\/json">(.+?)<\/script>/s)[1]
  assert.deepEqual(JSON.parse(content),guestCopy(p))
  assert.ok(!html.includes(p.client)&&!html.includes(p.profile))
})

test('三个软装主题提供可独立使用的完整色板，样板间与旧方案有一致的自动搭配',()=>{
  const keys=['accent','drape','fabric','metal','rug','scheme','stone','wall','wood']
  assert.deepEqual(Object.keys(themes),['atelier','noir','ink'])
  for(const [key,name] of [['atelier','云石暖白'],['noir','意式胡桃'],['ink','东方雅居']]){
    const p={decor:{scheme:key}}
    const finish=finishFor(p)
    assert.equal(decorName(p),name)
    assert.deepEqual({...finish,name},themes[key])
    assert.deepEqual(Object.keys(finish).sort(),keys)
    for(const k of keys)if(k!=='scheme')assert.match(finish[k],/^#[a-f0-9]{6}$/i)
    finish.wood='#000000'
    assert.notEqual(finishFor(p).wood,finish.wood)
  }
  for(const [p,key] of [[makeDemo(),'atelier'],[makeVilla(),'noir']]){
    assert.deepEqual(p.decor,{scheme:'auto',auto:key,rooms:{}})
    const legacy=guestCopy(p)
    delete legacy.decor
    for(const r of p.rooms){
      assert.equal(choiceFor(p,r),key)
      assert.deepEqual(finishFor(legacy,r),finishFor(p,r))
    }
    assert.equal(legacy.decor,undefined)
  }
})

test('文字偏好优先于默认色名，重配更新自动推荐，不改手选方案或档案配色',()=>{
  for(const [preferences,expected] of [
    ['喜欢意式胡桃','noir'],['新中式与水墨，搭配胡桃木','ink'],['喜欢北欧奶油风','atelier'],
    ['偏爱宋韵','ink'],['不要意式，改成东方雅居','ink'],['中式不要，换成意式','noir'],
    ['不喜欢胡桃木','atelier'],['不要意式胡桃','atelier'],['希望客厅暖白光','noir']
  ]){
    const p=configure({rooms:[sampleRoom('a')],style:'烟灰胡桃',preferences})
    assert.equal(choiceFor(p),expected,preferences)
    assert.equal(choiceFor(guestCopy(p)),expected)
  }
  const p=makeDemo(),before=structuredClone(p),r=p.rooms[0]
  p.decor.scheme='noir'
  p.preferences+='喜欢东方雅居，搭配米白织物'
  configure(p,before)
  assert.equal(p.decor.auto,'ink')
  assert.equal(choiceFor(p,r),'noir')
  p.decor.scheme='auto'
  assert.equal(choiceFor(p,r),'ink')
  assert.deepEqual(p.palette,before.palette)
  assert.equal(p.style,before.style)
  assert.deepEqual(p.devices,before.devices)
})

test('参考图或微调色卡保持四个原色，切换全屋与逐间软装后仍可恢复',()=>{
  const palette={wood:'#B48659',accent:'#1e2520',fabric:'#f9d3cf',rug:'#b1be98'}
  for(const style of ['参考图 1','参考图 4','自选配色','浅海微风']){
    const p=makeVilla()
    Object.assign(p,{style,palette,preferences:'想要东方雅居。'})
    configure(p)
    const [a,b]=p.rooms
    assert.equal(choiceFor(p,a),'source')
    assert.equal(decorName(p),'档案配色')
    const {name,...ink}=themes.ink
    assert.deepEqual(finishFor(p,a),{...ink,...palette})
    p.decor.scheme='noir'
    p.decor.rooms[a.id]='source'
    assert.equal(choiceFor(p,a),'source')
    assert.equal(choiceFor(p,b),'noir')
    assert.deepEqual(finishFor(p,a),finishFor(guestCopy(p),a))
    delete p.decor.rooms[a.id]
    assert.equal(choiceFor(p,a),'noir')
    p.decor.scheme='source'
    assert.deepEqual(finishFor(p,b),{...ink,...palette})
    assert.equal(p.style,style)
    assert.deepEqual(p.palette,palette)
  }
})

test('同名房间跨层精修互不影响，改名保留，删除或改用途清除原来的搭配',()=>{
  const p=makeVilla()
  const [a,b,c]=p.floors.map(f=>p.rooms.find(r=>r.floor===f.id&&r.type==='living'))
  a.name=b.name=c.name='会客室'
  p.decor.rooms={[a.id]:'atelier',[b.id]:'ink',[c.id]:'source'}
  assert.deepEqual([a,b,c].map(r=>choiceFor(p,r)),['atelier','ink','source'])
  const draft=structuredClone(p)
  draft.rooms=draft.rooms.filter(r=>r.id!==a.id)
  draft.rooms.find(r=>r.id===b.id).name='阅读厅'
  draft.rooms.find(r=>r.id===c.id).type='bedroom'
  configure(draft,p)
  assert.deepEqual(draft.decor.rooms,{[b.id]:'ink'})
  assert.equal(choiceFor(draft,c),'noir')
  assert.equal(Object.keys(p.decor.rooms).length,3)
  assert.deepEqual(decorFor(draft),draft.decor)
})

test('访客软装仅带有效枚举与现存房间，原始描述不会进入导出，错误颜色单项回退',()=>{
  const p=makeDemo()
  p.preferences='私密偏好：新中式'
  configure(p)
  const [a,b]=p.rooms
  p.decor={...p.decor,extra:'私密设备',scheme:'constructor',
    rooms:{[a.id]:'source',[b.id]:'私密备注',stale:'noir',constructor:'ink'}}
  p.palette.wood={file:'私密附件'}
  const guest=guestCopy(p)
  assert.deepEqual(guest.decor,{scheme:'auto',auto:'ink',rooms:{[a.id]:'source'}})
  assert.doesNotMatch(JSON.stringify(guest),/私密/)
  assert.equal(guest.palette.wood,themes.ink.wood)
  assert.equal(finishFor(guest,a).wood,themes.ink.wood)
  assert.equal(finishFor(guest,a).accent,p.palette.accent)
  for(const r of p.rooms)assert.deepEqual(finishFor(guest,r),finishFor(p,r))
  guest.decor.rooms[a.id]='noir'
  assert.equal(choiceFor(p,a),'source')
  const partial={...p,style:'参考图 1'}
  assert.deepEqual(finishFor(guestCopy(partial),b),finishFor(partial,b))
  p.decor={scheme:'__proto__',auto:'constructor',rooms:{[a.id]:{private:'私密'}}}
  assert.deepEqual(guestCopy(p).decor,{scheme:'auto',auto:'ink',rooms:{}})
  assert.equal(choiceFor(p,a),'ink')
})
